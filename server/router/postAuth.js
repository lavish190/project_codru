const express = require("express");
const Post = require("../models/postSchema"); 
const Blog = require("../models/blogSchema");
const User = require("../models/userSchema");
const authenticate = require("../middleware/authenticate");
const { requireStaff } = require("../middleware/requireRole");
const { cleanResources } = require("./blogResources");
// Public address of this API (download links on the website point here)
const API_PUBLIC_URL = String(process.env.PUBLIC_API_URL || "https://api.curiousteamlearning.com").replace(/\/+$/, "");
const sendAutoNotification = require("../utils/notify");
const {
  publishToLinkedIn, updateLinkedInPost, deleteFromLinkedIn, publishToFacebook, updateFacebookPost, deleteFromFacebook
} = require('../utils/publishers');
const { checkSocialLimits, isSelected } = require("../utils/socialLimits");
const { queueIndexPost, recordInteraction, refreshPostActivity } = require("../utils/feedEngine");
const UploadedImage = require("../models/uploadedImageSchema");
const {
  isCloudinaryConfigured, warnNotConfigured, publicIdFromUrl, getImageResource, destroyImage
} = require("../utils/cloudinary");
const router = express.Router();

const MAX_COMMENT_LENGTH = 2000;
const SCHEDULE_GRACE_MS = 60 * 1000; // a time up to 1 minute in the past counts as "now"

// Deletes post images from Cloudinary, but only ones this user uploaded (claimed)
// and that no other post or blog cover still uses. Never throws.
const cleanupPostImages = async (urls, ownerId, { excludePostId } = {}) => {
  const result = { deleted: [], skipped: [] };
  const list = [...new Set((urls || []).filter((u) => typeof u === "string"))].slice(0, 20);
  if (list.length === 0) return result;
  if (!isCloudinaryConfigured()) {
    warnNotConfigured();
    result.skipped = list;
    return result;
  }
  for (const url of list) {
    try {
      const publicId = publicIdFromUrl(url);
      if (!publicId) { result.skipped.push(url); continue; }
      const claim = await UploadedImage.findOne({ publicId });
      if (!claim || claim.userId.toString() !== ownerId.toString()) { result.skipped.push(url); continue; }
      const usedElsewhere = await Post.exists({
        images: url,
        ...(excludePostId ? { _id: { $ne: excludePostId } } : {})
      }) || await Blog.exists({ coverImage: url }) || await User.exists({ photo: url });
      if (usedElsewhere) { result.skipped.push(url); continue; }
      await destroyImage(publicId);
      await UploadedImage.deleteOne({ _id: claim._id });
      result.deleted.push(url);
    } catch (err) {
      console.error("Cloudinary Cleanup Error:", err.message);
      result.skipped.push(url);
    }
  }
  return result;
};
const slugify = require('slugify');
const { hiddenTestAccountIds, getTestAccounts } = require("../utils/testAccounts");

// LinkedIn and Facebook: how to post to each and where each keeps the id of our copy.
const SOCIAL_PLATFORMS = {
  linkedin: {
    label: "LinkedIn",
    publish: async (post) => ({ postUrn: (await publishToLinkedIn(post)) || null }),
    emptyIds: { postUrn: null }
  },
  facebook: {
    label: "Facebook",
    publish: async (post) => {
      const result = await publishToFacebook(post);
      return { postId: result?.postId || null, pageId: result?.pageId || null };
    },
    emptyIds: { postId: null, pageId: null }
  }
};
const SOCIAL_KEYS = Object.keys(SOCIAL_PLATFORMS);

// Posts to the given platforms at the same time and records each result on the post.
// Never throws: a failure is saved as status "failed" with the reason.
const publishToSocialNow = async (post, keys) => {
  await Promise.all(keys.map(async (key) => {
    const platform = SOCIAL_PLATFORMS[key];
    try {
      const ids = await platform.publish(post);
      post.distribution[key] = { status: "posted", scheduledFor: null, publishedAt: new Date(), errorLog: null, ...ids };
    } catch (err) {
      console.error(`${platform.label} Post Failed:`, err.message);
      post.distribution[key] = { status: "failed", scheduledFor: null, publishedAt: null, errorLog: err.message || "API Error", ...platform.emptyIds };
    }
  }));
  post.markModified("distribution");
};

// ==========================================
// 1. CREATE A POST (Supports Multi-Platform & Scheduling)
// ==========================================
router.post("/posts", authenticate, async (req, res) => {
  try {
    const { content, images } = req.body;
    const distribution = req.body.distribution || {};

    if (!content && (!images || images.length === 0)) {
      return res.status(400).json({ error: "Post must contain text or an image." });
    }
    if (content !== undefined && typeof content !== "string") return res.status(400).json({ error: "Invalid content" });
    if (images !== undefined && (!Array.isArray(images) || images.some((u) => typeof u !== "string"))) {
      return res.status(400).json({ error: "Invalid images" });
    }

    // LinkedIn / Facebook: the server decides the status from the time, and never trusts
    // ids or "posted" from the client. A future time = scheduled, otherwise post right away.
    const socialChoice = {};
    for (const key of SOCIAL_KEYS) {
      const entry = distribution[key];
      if (!isSelected(entry)) { socialChoice[key] = { status: "unselected" }; continue; }
      const when = entry.scheduledFor ? new Date(entry.scheduledFor) : null;
      if (when && isNaN(when.getTime())) return res.status(400).json({ error: `Invalid ${SOCIAL_PLATFORMS[key].label} time` });
      socialChoice[key] = when && when.getTime() > Date.now()
        ? { status: "scheduled", scheduledFor: when }
        : { status: "now" };
    }
    const socialTargets = SOCIAL_KEYS.filter((key) => socialChoice[key].status !== "unselected");
    const limitError = checkSocialLimits({ content, images }, socialTargets);
    if (limitError) return res.status(400).json({ error: limitError });

    // --- 1. BACKWARDS COMPATIBILITY LOGIC ---
    let postStatus = "published";
    let parsedDate = null;
    const cuteSchedule = distribution?.cute?.scheduledFor;

    if (cuteSchedule) {
      parsedDate = new Date(cuteSchedule);
      if (parsedDate > new Date()) {
        postStatus = "scheduled";
      }
    }

    const plainText = content ? content.replace(/(<([^>]+)>)/gi, "").substring(0, 40) : "post";
    const baseSlug = slugify(plainText, { lower: true, strict: true });
    const uniqueId = Math.random().toString(36).substring(2, 6);
    const slug = `${baseSlug}-${uniqueId}`;

    // --- 2. CREATE POST ---
    const newPost = new Post({
      userId: req.userId,
      content: content || "",
      images: images || [],
      status: postStatus, 
      scheduledFor: parsedDate, 
      distribution: {
        cute: {
          status: postStatus === "scheduled" ? "scheduled" : "posted",
          scheduledFor: postStatus === "scheduled" ? parsedDate : null,
          publishedAt: postStatus === "scheduled" ? null : new Date()
        },
        ...Object.fromEntries(SOCIAL_KEYS.map((key) => [key, socialChoice[key].status === "scheduled"
          ? { status: "scheduled", scheduledFor: socialChoice[key].scheduledFor }
          : { status: "unselected" }]))
      },
      slug: slug 
    });

    await newPost.save();
    queueIndexPost(newPost._id); // hashtags + meaning fingerprint, in the background

    // --- 3. UPDATE USER ARRAY ---
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    user.posts.push(newPost._id);
    await user.save();

    // --- 4. LINKEDIN / FACEBOOK (post right away; scheduled ones go out from the cron job) ---
    const postNowTo = SOCIAL_KEYS.filter((key) => socialChoice[key].status === "now");
    if (postNowTo.length > 0) {
      await publishToSocialNow(newPost, postNowTo);
      await newPost.save();
    }

    // 3. PING CLOUDFLARE IF INSTANTLY PUBLISHED
    if (postStatus === "published") {
      const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
      if (cloudflareWebhookUrl) {
        fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
      }
    }

    // --- 5. RESPOND TO FRONTEND ---
    res.status(201).json({ 
      message: postStatus === "scheduled" ? "Post scheduled successfully!" : "Post created successfully", 
      newPost 
    });
  } catch (err) {
    console.error("Post Creation Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. FETCH ALL POSTS (WITH NESTED REPLIES)
// ==========================================
// ==========================================
// 2. SCALABLE FEED (Pagination & DB Sorting)
// ==========================================
router.get("/posts", authenticate, async (req, res) => {
  try {
    const userId = req.userId || req.user._id;
    
    // Pagination setup (Defaults to page 1, 20 posts per page)
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20; 
    const skip = (page - 1) * limit;

    const currentUser = await User.findById(userId).select("following");
    const followingIds = currentUser.following || [];
    // Combine following IDs with the user's own ID so they see their own posts too
    const priorityUserIds = [...followingIds, userId]; 

    // 1. FAST DB QUERY: Fetch only 20 Followed/Own posts
    let followedPosts = await Post.find({ 
        status: { $ne: "scheduled" },
        userId: { $in: priorityUserIds } 
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate({
        path: "comments",
        populate: { path: "user replies.user", select: "name username photo" }
      })
      .populate("userId", "name username photo")
      .populate("likedBy", "name username photo");

    // 2. FAST DB QUERY: If they follow no one (or need more content), backfill with Global posts
    let globalPosts = [];
    if (followedPosts.length < limit) {
      const remainingLimit = limit - followedPosts.length;
      
      const testIds = await hiddenTestAccountIds(req.user); // demo accounts' posts stay out
      globalPosts = await Post.find({
          status: { $ne: "scheduled" },
          userId: { $nin: [...priorityUserIds, ...testIds] } // Exclude the ones we just fetched
        })
        .sort({ createdAt: -1 })
        .skip(skip) // Keeps pagination accurate
        .limit(remainingLimit)
        .populate({
          path: "comments",
          populate: { path: "user replies.user", select: "name username photo" }
        })
        .populate("userId", "name username photo")
        .populate("likedBy", "name username photo");
    }

    // Combine them
    const feed = [...followedPosts, ...globalPosts];

    // 🚨 SEND RESPONSE IMMEDIATELY 🚨
    // The user gets their feed instantly without waiting for the auto-heal loop!
    res.status(200).json(feed);

    // ==========================================
    // ⚡ BACKGROUND PROCESS (Non-Blocking)
    // ==========================================
    // This runs AFTER the user already got their feed.
    (async () => {
      try {
        let dbUpdated = false;
        
        // We only loop through the 20 posts we just fetched, not the whole database!
        for (let post of feed) {
          if (!post.slug) {
            const plainText = post.content ? post.content.replace(/(<([^>]+)>)/gi, "").substring(0, 40) : "post";
            const baseSlug = slugify(plainText, { lower: true, strict: true });
            const uniqueId = Math.random().toString(36).substring(2, 6);
            
            // Because 'post' is a JSON object here, we must fetch the Mongoose document to save it
            await Post.updateOne(
              { _id: post._id }, 
              { $set: { slug: `${baseSlug}-${uniqueId}` } }
            );
            dbUpdated = true;
          }
        }

        if (dbUpdated) {
          const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
          if (cloudflareWebhookUrl) fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
        }
      } catch (bgErr) {
        console.error("Background Heal Error:", bgErr);
      }
    })(); // Immediately Invoked Async Function

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// POST IMAGES: CLAIM (right after upload) AND DELETE ORPHANS
// Declared before /posts/:postId so "images" is never read as a post id.
// ==========================================
const CLAIM_WINDOW_MS = 30 * 60 * 1000; // only images uploaded in the last 30 minutes can be claimed

router.post("/posts/images/claim", authenticate, async (req, res) => {
  try {
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.slice(0, 9) : [];
    if (urls.length === 0) return res.status(400).json({ message: "No URLs provided" });
    if (!isCloudinaryConfigured()) {
      warnNotConfigured();
      return res.status(200).json({ claimed: [], skipped: urls, configured: false });
    }

    const claimed = [];
    const skipped = [];
    for (const url of urls) {
      const publicId = publicIdFromUrl(url);
      if (!publicId) { skipped.push(url); continue; }
      const existing = await UploadedImage.findOne({ publicId });
      if (existing) {
        (existing.userId.toString() === req.userId.toString() ? claimed : skipped).push(url);
        continue;
      }
      const resource = await getImageResource(publicId);
      const uploadedAt = resource?.created_at ? new Date(resource.created_at).getTime() : 0;
      if (!uploadedAt || Date.now() - uploadedAt > CLAIM_WINDOW_MS) { skipped.push(url); continue; }
      try {
        await UploadedImage.create({ publicId, url, userId: req.userId });
        claimed.push(url);
      } catch (e) {
        if (e.code !== 11000) throw e;
        skipped.push(url); // someone else claimed it a moment earlier
      }
    }
    res.status(200).json({ claimed, skipped, configured: true });
  } catch (err) {
    console.error("Image Claim Error:", err);
    res.status(500).json({ error: "Failed to record images" });
  }
});

router.delete("/posts/images", authenticate, async (req, res) => {
  try {
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.slice(0, 9) : [];
    if (urls.length === 0) return res.status(400).json({ message: "No URLs provided" });
    const result = await cleanupPostImages(urls, req.userId);
    res.status(200).json(result);
  } catch (err) {
    console.error("Cloudinary Cleanup Error:", err);
    res.status(500).json({ error: "Failed to delete images" });
  }
});

// ==========================================
// 3. DELETE A POST
// ==========================================
router.delete("/posts/:postId", authenticate, async (req, res) => {
  try {
    const { postId } = req.params;
    const post = await Post.findById(postId);
    
    if (!post) return res.status(404).json({ message: "Post not found" });

    // Security check: Only the author can delete it
    if (post.userId.toString() !== req.userId.toString()) {
      return res.status(403).json({ message: "Unauthorized to delete this post" });
    }

    await Post.findByIdAndDelete(postId);
    
    // Remove from user's posts array
    await User.updateOne({ _id: req.userId }, { $pull: { posts: post._id } });

    // Clean up copies in the background: the LinkedIn post and the uploaded images
    (async () => {
      try {
        if (post.distribution?.linkedin?.postUrn) {
          await deleteFromLinkedIn({ userId: post.userId, postUrn: post.distribution.linkedin.postUrn });
        }
        if (post.distribution?.facebook?.postId) {
          await deleteFromFacebook({ userId: post.userId, postId: post.distribution.facebook.postId, pageId: post.distribution.facebook.pageId });
        }
        await cleanupPostImages(post.images, post.userId, { excludePostId: post._id });
      } catch (cleanupErr) {
        console.error("Post cleanup error:", cleanupErr.message);
      }
    })();
    
    return res.status(200).json({ message: "Post deleted successfully" });
  } catch (err) {
    return res.status(500).json({ error: "Internal Server Error" });
  }
});

// ==========================================
// 4. LIKE / UNLIKE A POST (THE SECURE ID METHOD)
// ==========================================
// 🚨 Ensure sendAutoNotification is imported at the top!

router.post("/posts/:postId/like", authenticate, async (req, res) => {
  try {
    const { postId } = req.params;
    
    // 1. Get the exact User ID (The person clicking the heart)
    const user = await User.findOne({ username: req.username });
    if (!user) return res.status(404).json({ error: "User not found" });
    const userId = user._id;

    if (!/^[0-9a-fA-F]{24}$/.test(postId)) return res.status(404).json({ error: "Post not found" });

    // 2. Atomic toggle: like if not liked yet, otherwise unlike.
    // Each update only matches in the right state, so two clicks at once can't lose a like.
    let hasLiked = false;
    let post = await Post.findOneAndUpdate(
      { _id: postId, likedBy: { $ne: userId } },
      { $push: { likedBy: userId }, $inc: { likes: 1 } },
      { returnDocument: "after" }
    );
    if (!post) {
      post = await Post.findOneAndUpdate(
        { _id: postId, likedBy: userId },
        { $pull: { likedBy: userId }, $inc: { likes: -1 } },
        { returnDocument: "after" }
      );
      if (!post) return res.status(404).json({ error: "Post not found" });
      hasLiked = true;
      // keep the counter equal to the real number of likes
      if (post.likes !== post.likedBy.length) {
        await Post.updateOne({ _id: postId }, { $set: { likes: post.likedBy.length } });
      }
    }
    
    recordInteraction(userId, postId, "like", !hasLiked); // smart feed taste (hasLiked = it was an unlike)

    // 3. 🚨 TRIGGER THE CENTRALIZED NOTIFICATION
    // Only notify if they LIKED it AND they aren't liking their own post
    if (!hasLiked && post.userId.toString() !== userId.toString()) {
      
      // We pass req.app so the helper can access the 'io' instance!
      await sendAutoNotification(
        req.app,                            // 1. The App instance for Socket.io
        post.userId,                        // 2. Recipient (Post Owner)
        `❤️ ${user.name} liked your post!`,    // 3. Message
        `post/${postId}`,                  // 4. Link for teleportation
        user.username                       // 5. Audit Log: The trigger person
      );

      // 🧹 NO MANUAL SOCKET CODE NEEDED HERE ANYMORE!
      // The helper just handled the save, the audit, and the live ping.
    }

    // 4. THE CRITICAL FIX: Re-fetch and populate
    const populatedPost = await Post.findById(postId).populate("likedBy", "name username photo");
    
    res.status(200).json(populatedPost);
  } catch (err) {
    console.error("Like Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 5. SAVE / UNSAVE A POST (THE SECURE ID METHOD)
// ==========================================
router.post("/posts/:postId/save", authenticate, async (req, res) => {
  try {
    const { postId } = req.params;
    
    // 1. Get the user
    const user = await User.findOne({ username: req.username });
    if (!user) return res.status(404).json({ message: "User not found" });

    const postExists = await Post.findById(postId);
    if (!postExists) return res.status(404).json({ message: "Post not found" });

    // 2. Safe Comparison
    const hasSaved = user.savedPosts.some((id) => id.toString() === postId.toString());

    if (hasSaved) {
      // UNSAVE
      user.savedPosts.pull(postId);
      await user.save();
      recordInteraction(user._id, postId, "save", false);
      return res.status(200).json({ message: "Post unsaved successfully", saved: false });
    } else {
      // SAVE
      user.savedPosts.push(postId);
      await user.save();
      recordInteraction(user._id, postId, "save", true);
      return res.status(200).json({ message: "Post saved successfully", saved: true });
    }
  } catch (error) {
    return res.status(500).json({ message: "Server error", error: error.message });
  }
});

// ==========================================
// 5.5. GET USER'S SAVED POST IDs (For UI loading)
// ==========================================
router.get("/saved-posts/ids", authenticate, async (req, res) => {
  try {
    const user = await User.findOne({ username: req.username });
    if (!user) return res.status(404).json({ message: "User not found" });
    res.status(200).json(user.savedPosts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const readCommentText = (body) => {
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return { error: "Text is required" };
  if (text.length > MAX_COMMENT_LENGTH) return { error: `Comments can be up to ${MAX_COMMENT_LENGTH} characters.` };
  return { text };
};

// ==========================================
// ADD COMMENT OR NESTED REPLY
// ==========================================
router.post("/posts/:postId/comments", authenticate, async (req, res) => {
  try {
    const { postId } = req.params;
    const { parentId } = req.body;
    const { text, error } = readCommentText(req.body);
    if (error) return res.status(400).json({ error });
    if (!/^[0-9a-fA-F]{24}$/.test(postId)) return res.status(404).json({ error: "Post not found" });

    const post = await Post.findById(postId).select("userId comments._id comments.user comments.replies._id");
    if (!post) return res.status(404).json({ error: "Post not found" });

    // We need the sender for both the notification message and the Audit Log
    const sender = await User.findById(req.userId);
    if (!sender) return res.status(404).json({ error: "User not found" });

    const newComment = {
      user: req.userId,
      text,
      likedBy: [],
      dislikedBy: [],
      replies: []
    };

    let recipientId = null;
    let notificationMessage = "";

    if (parentId) {
      // 1. Handle REPLIES. Replies go one level deep for now (like Instagram):
      // a reply to a reply joins the same top-level comment's thread.
      const pid = String(parentId);
      const topLevel = post.comments.find((c) =>
        c._id.toString() === pid || (c.replies || []).some((r) => r._id && r._id.toString() === pid)
      );
      if (!topLevel) return res.status(404).json({ error: "Parent comment not found" });

      const updated = await Post.updateOne(
        { _id: postId, "comments._id": topLevel._id },
        { $push: { "comments.$.replies": newComment } }
      );
      if (updated.matchedCount === 0) return res.status(404).json({ error: "Parent comment not found" });

      recipientId = topLevel.user;
      notificationMessage = `💬 ${sender.name} replied to your comment!`;

    } else {
      // 2. Handle TOP-LEVEL COMMENTS
      await Post.updateOne({ _id: postId }, { $push: { comments: newComment } });
      
      recipientId = post.userId;
      notificationMessage = `📝 ${sender.name} commented on your post!`;
    }

    await refreshPostActivity(postId);
    recordInteraction(req.userId, postId, "comment", true);

    // 3. 🚨 TRIGGER THE STANDARDIZED NOTIFICATION
    // Notify only if there's a recipient AND they aren't notifying themselves
    if (recipientId && recipientId.toString() !== req.userId.toString()) {
      
      await sendAutoNotification(
        req.app,               // Socket.io instance
        recipientId,           // Who gets it? (Post owner or Comment owner)
        notificationMessage,   // Dynamic message
        `post/${postId}`,     // Link to the post
        sender.username        // 🕵️‍♂️ Audit Log: Who triggered the comment?
      );

      // Cleaned up: No more manual push or manual io.emit here!
    }

    // 4. DEEP POPULATE
    const updatedPost = await Post.findById(postId).populate({
      path: 'comments',
      populate: {
        path: 'user replies.user',
        select: 'name username photo'
      }
    });

    res.status(201).json({ message: "Success", comments: updatedPost.comments });
    
  } catch (err) {
    console.error("COMMENT ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 7. EDIT A POST (Now supports split-scheduling)
// ==========================================
router.put("/posts/:postId", authenticate, async (req, res) => {
  try {
    const { postId } = req.params;
    if (!/^[0-9a-fA-F]{24}$/.test(postId)) return res.status(404).json({ message: "Post not found" });

    // The client says what the user wants (text, feed time, LinkedIn/Facebook on/off and time).
    // The server works out the statuses, so an edit can't fake "posted" or post twice.
    const { content } = req.body;
    const distribution = req.body.distribution || {};

    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ message: "Post not found" });

    // Security check: Only the author can edit
    if (post.userId.toString() !== req.userId.toString()) {
      return res.status(403).json({ message: "Unauthorized to edit this post" });
    }

    let contentChanged = false;
    if (content !== undefined) {
      if (typeof content !== "string") return res.status(400).json({ error: "Invalid content" });
      const hasText = content.replace(/<[^>]*>/g, "").trim().length > 0;
      if (!hasText && (!post.images || post.images.length === 0)) {
        return res.status(400).json({ error: "Post must contain text or an image." });
      }
      contentChanged = content !== post.content;
      post.content = content;
    }

    const now = Date.now();
    const parseTime = (value) => {
      if (value === undefined || value === null || value === "") return null;
      const d = new Date(value);
      return isNaN(d.getTime()) ? "invalid" : d;
    };
    const isFuture = (d) => d.getTime() > now;
    const isTooOld = (d) => d.getTime() < now - SCHEDULE_GRACE_MS;

    if (!post.distribution) post.distribution = {};
    let publishedToFeedNow = false;

    // --- CuTe feed ---
    const cuteState = post.distribution.cute?.status || (post.status === "scheduled" ? "scheduled" : "posted");
    const cuteTime = parseTime(distribution.cute?.scheduledFor !== undefined ? distribution.cute.scheduledFor : req.body.scheduledFor);
    if (cuteTime === "invalid") return res.status(400).json({ error: "Invalid schedule time" });

    if (cuteState !== "unselected") {
      if (post.status === "scheduled") {
        if (cuteTime && isFuture(cuteTime)) {
          post.scheduledFor = cuteTime;
          post.distribution.cute = { status: "scheduled", scheduledFor: cuteTime, publishedAt: null };
        } else if (cuteTime && isTooOld(cuteTime)) {
          return res.status(400).json({ error: "Please pick a time in the future." });
        } else {
          // no time (or "now"): publish to the feed right away
          post.status = "published";
          post.scheduledFor = null;
          post.createdAt = new Date();
          post.distribution.cute = { status: "posted", scheduledFor: null, publishedAt: new Date() };
          publishedToFeedNow = true;
        }
      } else if (cuteTime && isFuture(cuteTime)) {
        // a live post turned back into a scheduled one
        post.status = "scheduled";
        post.scheduledFor = cuteTime;
        post.distribution.cute = { status: "scheduled", scheduledFor: cuteTime, publishedAt: null };
      }
      // a live post with no new future time stays as it is
    }

    // --- LinkedIn and Facebook ---
    // Same rules for both. Once a copy is posted it is never posted again.
    const postNowTo = [];
    for (const key of SOCIAL_KEYS) {
      const platform = SOCIAL_PLATFORMS[key];
      const current = post.distribution[key] || { status: "unselected" };
      const state = current.status || "unselected";
      const incoming = distribution[key];
      if (incoming === undefined || state === "posted") continue; // not sent: keep it as it is

      if (!isSelected(incoming)) {
        if (state === "scheduled" || state === "failed") {
          post.distribution[key] = { status: "unselected", scheduledFor: null, publishedAt: null, errorLog: null, ...platform.emptyIds };
        }
        continue;
      }
      const when = parseTime(incoming.scheduledFor);
      if (when === "invalid") return res.status(400).json({ error: `Invalid ${platform.label} time` });
      if (when && isFuture(when)) {
        post.distribution[key] = { status: "scheduled", scheduledFor: when, publishedAt: null, errorLog: null, ...platform.emptyIds };
      } else if (when && isTooOld(when) && state !== "failed") {
        return res.status(400).json({ error: `Please pick a ${platform.label} time in the future.` });
      } else if (state === "unselected" || state === "scheduled") {
        // newly turned on, or moved to "now": really post it (below), don't just mark it
        postNowTo.push(key);
      }
      // a failed copy stays failed unless a new future time is picked
    }

    // Check the length for every platform the text will still go to
    const goingTo = SOCIAL_KEYS.filter((key) => {
      const st = post.distribution[key]?.status;
      if (postNowTo.includes(key) || st === "scheduled") return true;
      return st === "posted" && contentChanged; // a posted copy gets the new text too
    });
    const limitError = checkSocialLimits({ content: post.content, images: post.images }, goingTo);
    if (limitError) return res.status(400).json({ error: limitError });

    if (postNowTo.length > 0) await publishToSocialNow(post, postNowTo);

    // Copies already on LinkedIn or Facebook get the new text too (images can't change there)
    const socialWarnings = [];
    if (contentChanged) {
      const li = post.distribution.linkedin;
      const fb = post.distribution.facebook;
      const updates = [];
      if (li?.status === "posted" && li.postUrn && !postNowTo.includes("linkedin")) {
        updates.push(["LinkedIn", () => updateLinkedInPost({ userId: post.userId, postUrn: li.postUrn, content: post.content })]);
      }
      if (fb?.status === "posted" && fb.postId && !postNowTo.includes("facebook")) {
        updates.push(["Facebook", () => updateFacebookPost({ userId: post.userId, postId: fb.postId, pageId: fb.pageId, content: post.content })]);
      }
      await Promise.all(updates.map(async ([label, run]) => {
        try {
          await run();
        } catch (updErr) {
          console.error(`${label} Edit Failed:`, updErr.message);
          socialWarnings.push(`the ${label} copy was not updated (${updErr.message})`);
        }
      }));
    }
    const socialWarning = socialWarnings.length ? `Saved here, but ${socialWarnings.join("; ")}` : null;

    post.markModified("distribution");
    await post.save();
    if (contentChanged) queueIndexPost(post._id); // new text: new hashtags + fingerprint

    if (publishedToFeedNow) {
      const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
      if (cloudflareWebhookUrl) fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
    }

    const body = post.toObject();
    if (socialWarning) body.socialWarning = socialWarning;
    res.status(200).json(body);
  } catch (err) {
    console.error("Post Edit Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 8. GET A SINGLE POST (Strict Regex Check)
// ==========================================
router.get("/posts/single/:idOrSlug", async (req, res) => {
  try {
    let { idOrSlug } = req.params;

    // 1. Strip .html just in case it carried over
    idOrSlug = idOrSlug.replace('.html', '').trim();
    
    // 2. 🚨 THE FIX: Strict Regex to prevent Mongoose bugs!
    // Only true 24-character hex strings are treated as ObjectIds
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrSlug);
    const query = isObjectId ? { _id: idOrSlug } : { slug: idOrSlug };

    console.log(`[Single Post] Searching by ${isObjectId ? 'ID' : 'Slug'}:`, idOrSlug);

    const post = await Post.findOne(query)
      .populate({
        path: "comments",
        populate: { path: "user replies.user", select: "name username photo" }
      })
      .populate("userId", "name username photo")
      .populate("likedBy", "name username photo")
      .populate({ path: "comments.user", select: "name username photo" })
      .populate({ path: "comments.replies.user", select: "name username photo" });

    if (!post) {
      console.log(`[Single Post] ❌ Not found in DB:`, idOrSlug);
      return res.status(404).json({ message: "Post not found" });
    }

    if (post.status === "scheduled") {
      return res.status(403).json({ message: "This post has not been published yet." });
    }

    res.status(200).json(post);
  } catch (err) {
    console.error("[Single Post] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 9. GET "MY POSTS" (For Dashboard)
// ==========================================
router.get("/my-posts", authenticate, async (req, res) => {
  try {
    const user = await User.findOne({ username: req.username });
    if (!user) return res.status(404).json({ message: "User not found" });

    // Find all posts where the author is the logged-in user
    const myPosts = await Post.find({ userId: user._id })
      .populate("userId", "name username photo")
      .sort({ createdAt: -1 }); // Newest first

    res.status(200).json(myPosts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 10. GET "SAVED POSTS" (For Dashboard)
// ==========================================
router.get("/saved-posts", authenticate, async (req, res) => {
  try {
    // Find the user and populate their entire savedPosts array with the post data!
    const user = await User.findOne({ username: req.username }).populate({
      path: "savedPosts",
      populate: { path: "userId", select: "name username photo" } // Get the author's face too!
    });
    
    if (!user) return res.status(404).json({ message: "User not found" });

    // Reverse the array so the most recently saved posts show up first
    const savedPosts = user.savedPosts.reverse();
    res.status(200).json(savedPosts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Example for Comment Like/Dislike Toggle
// ==========================================
// LIKE / UNLIKE A COMMENT (top-level comments and their replies)
// ==========================================
// Atomic toggle: $addToSet / $pull on just that comment, so votes at the same time can't
// overwrite each other. Returns the post (with the comment) or null.
const toggleCommentLike = async (commentId, userId, postId) => {
  if (!/^[0-9a-fA-F]{24}$/.test(String(commentId))) return null;
  const base = postId ? { _id: postId } : {};
  const top = await Post.findOne({ ...base, "comments._id": commentId }).select("_id comments._id comments.likedBy");
  if (top) {
    const c = top.comments.find((x) => x._id.toString() === String(commentId));
    const liked = (c.likedBy || []).some((id) => id.toString() === userId.toString());
    await Post.updateOne(
      { _id: top._id },
      liked ? { $pull: { "comments.$[c].likedBy": userId } } : { $addToSet: { "comments.$[c].likedBy": userId } },
      { arrayFilters: [{ "c._id": c._id }] }
    );
    return top._id;
  }
  const withReply = await Post.findOne({ ...base, "comments.replies._id": commentId }).select("_id comments.replies._id comments.replies.likedBy");
  if (withReply) {
    let reply = null;
    for (const c of withReply.comments) {
      reply = (c.replies || []).find((r) => r._id && r._id.toString() === String(commentId));
      if (reply) break;
    }
    const liked = (reply?.likedBy || []).some((id) => id.toString() === userId.toString());
    await Post.updateOne(
      { _id: withReply._id },
      liked ? { $pull: { "comments.$[].replies.$[r].likedBy": userId } } : { $addToSet: { "comments.$[].replies.$[r].likedBy": userId } },
      { arrayFilters: [{ "r._id": reply._id }] }
    );
    return withReply._id;
  }
  return null;
};

const findCommentIn = (list, commentId) => {
  for (const c of list || []) {
    if (c._id && c._id.toString() === String(commentId)) return c;
    const found = findCommentIn(c.replies, commentId);
    if (found) return found;
  }
  return null;
};

// Used by PostCard (expects the post's comments back)
router.post("/posts/:postId/comments/:commentId/like", authenticate, async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    if (!/^[0-9a-fA-F]{24}$/.test(postId)) return res.status(404).json({ error: "Post not found" });
    const found = await toggleCommentLike(commentId, req.userId, postId);
    if (!found) return res.status(404).json({ error: "Comment not found" });
    const updatedPost = await Post.findById(postId).populate({
      path: 'comments',
      populate: { path: 'user replies.user', select: 'name username photo' }
    });
    res.status(200).json({ comments: updatedPost.comments });
  } catch (err) {
    console.error("VOTE ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});

// Older endpoint (kept for compatibility): returns the comment's likes
router.post("/comment/:commentId/vote", authenticate, async (req, res) => {
  try {
    const { commentId } = req.params;
    const postId = await toggleCommentLike(commentId, req.userId);
    if (!postId) return res.status(404).json({ error: "Comment not found" });
    const post = await Post.findById(postId).select("comments");
    const target = findCommentIn(post.comments, commentId);
    res.status(200).json({ likes: target?.likedBy?.length || 0, likedBy: target?.likedBy || [] });
  } catch (err) {
    console.error("VOTE ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// EDIT A COMMENT OR REPLY (only the person who wrote it)
// ==========================================
router.put("/posts/:postId/comments/:commentId", authenticate, async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const { text, error } = readCommentText(req.body);
    if (error) return res.status(400).json({ error });
    if (![postId, commentId].every((id) => /^[0-9a-fA-F]{24}$/.test(id))) return res.status(404).json({ error: "Comment not found" });

    const post = await Post.findById(postId).select("comments._id comments.user comments.replies._id comments.replies.user");
    const isIt = (c) => String(c._id) === commentId;
    const top = post?.comments.find((c) => isIt(c) || c.replies.some(isIt));
    const isReply = !!top && !isIt(top);
    const comment = isReply ? top.replies.find(isIt) : top;
    if (!comment) return res.status(404).json({ error: "Comment not found" });
    if (comment.user.toString() !== req.userId.toString()) return res.status(403).json({ error: "You can only edit your own comments." });

    const path = isReply ? "comments.$[c].replies.$[r]" : "comments.$[c]";
    // Changes just this comment, so likes and replies that come in meanwhile are kept
    await Post.updateOne(
      { _id: postId },
      { $set: { [`${path}.text`]: text, [`${path}.editedAt`]: new Date() } },
      { arrayFilters: [{ "c._id": top._id }, ...(isReply ? [{ "r._id": comment._id }] : [])] }
    );

    const updatedPost = await Post.findById(postId).populate({
      path: 'comments',
      populate: { path: 'user replies.user', select: 'name username photo' }
    });
    res.status(200).json({ comments: updatedPost.comments });
  } catch (err) {
    console.error("COMMENT EDIT ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// DELETE A COMMENT OR REPLY
// ==========================================
router.delete("/posts/:postId/comments/:commentId", authenticate, async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const requestUserId = req.userId.toString();

    // Recursive function to find and remove the comment
    const findAndRemove = (list) => {
      for (let i = 0; i < list.length; i++) {
        if (list[i]._id.toString() === commentId) {
          
          // THE FIX: Safely extract IDs whether they are populated objects or raw ObjectIds
          const commentAuthorId = list[i].user._id ? list[i].user._id.toString() : list[i].user.toString();
          const postAuthorId = post.userId._id ? post.userId._id.toString() : post.userId.toString();

          // Security check: Only the comment author or the POST author can delete it
          if (commentAuthorId === requestUserId || postAuthorId === requestUserId) {
            list.splice(i, 1);
            return true;
          }
          
          throw new Error("You are not authorized to delete this comment.");
        }
        
        // Check nested replies
        if (list[i].replies && findAndRemove(list[i].replies)) return true;
      }
      return false;
    };

    try {
      const removed = findAndRemove(post.comments);
      if (!removed) return res.status(404).json({ error: "Comment not found" });
    } catch (e) {
      return res.status(403).json({ error: e.message }); // This is what threw the 403!
    }

    // Save the changes
    post.markModified('comments');
    await post.save();
    await refreshPostActivity(postId);
    
    // Return populated comments so the UI updates with photos intact
    const updatedPost = await Post.findById(postId).populate({
      path: 'comments',
      populate: { path: 'user replies.user', select: 'name username photo' }
    });

    res.status(200).json({ comments: updatedPost.comments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// SEARCH / EXPLORE ROUTE
// GET /api/search?q=keyword
// ==========================================
router.get("/search", authenticate, async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    if (!q) return res.status(200).json({ users: [], posts: [] });

    // 1. Clean the search term (remove # if they searched for a hashtag specifically)
    // and escape it, so characters like "(" are searched as text, not regex code.
    const searchTerm = escapeRegex(q.replace(/^#/, ''));
    if (!searchTerm) return res.status(200).json({ users: [], posts: [] });

    // Demo accounts and their posts are left out (unless a demo account is searching)
    const testIds = await hiddenTestAccountIds(req.user);
    const notTest = testIds.length ? { $nin: testIds } : null;

    // 2. Search Users (Matches name or username)
    const users = await User.find({
      $or: [
        { name: { $regex: searchTerm, $options: "i" } },
        { username: { $regex: searchTerm, $options: "i" } }
      ],
      ...(notTest ? { _id: notTest } : {})
    }).select("name username photo").limit(10);

    // 3. Search Posts (Matches text content or hashtags)
    const posts = await Post.find({
      status: { $ne: "scheduled" },
      content: { $regex: searchTerm, $options: "i" },
      ...(notTest ? { userId: notTest } : {})
    })
      .populate("userId", "name username photo")
      .populate("likedBy", "name username photo")
      .populate({ path: "comments", select: "_id" }) // Just get comment count for feed
      .sort({ createdAt: -1 })
      .limit(20);

    res.status(200).json({ users, posts });
  } catch (err) {
    console.error("Search Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// EXPORT ALL POSTS FOR CLOUDFLARE PYTHON SCRIPT (WITH AUTO-HEALING)
// ==========================================
router.get("/posts/export", async (req, res) => {
  try {
    // The public website never shows demo accounts' posts
    const { ids: testIds } = await getTestAccounts();
    const posts = await Post.find({ status: { $ne: "scheduled" }, ...(testIds.length ? { userId: { $nin: testIds } } : {}) })
      .populate("userId", "name username photo")
      .sort({ createdAt: -1 });
    
    let dbUpdated = false;

    const formattedPosts = await Promise.all(posts.map(async (post) => {
      let currentSlug = post.slug;

      // 🚨 AUTO-HEALING: Use updateOne to prevent VersionErrors!
      if (!currentSlug) {
        const plainText = post.content ? post.content.replace(/(<([^>]+)>)/gi, "").substring(0, 40) : "post";
        const baseSlug = slugify(plainText, { lower: true, strict: true });
        const uniqueId = Math.random().toString(36).substring(2, 6);
        currentSlug = `${baseSlug}-${uniqueId}`;
        
        await Post.updateOne(
          { _id: post._id },
          { $set: { slug: currentSlug } }
        );
        dbUpdated = true;
      }

      return {
        id: post._id.toString(),
        slug: currentSlug,
        content: post.content,
        images: post.images?.length > 0 ? post.images : (post.imageUrl ? [post.imageUrl] : []),
        authorName: post.userId?.name,
        authorUsername: post.userId?.username,
        authorPhoto: post.userId?.photo,
        date: (post.createdAt || post._id.getTimestamp()).toLocaleDateString("en-US", { year: 'numeric', month: 'long', day: 'numeric' }),
        likes: post.likes
      };
    }));

    // Optional: If you want to know when it healed during export
    if (dbUpdated) console.log("✅ Auto-healed missing slugs during export!");

    res.status(200).json(formattedPosts);
  } catch (err) {
    console.error("Export Error:", err);
    res.status(500).json({ error: err.message });
  }
});


// ==========================================
// BLOG CROSS-PROMOTION (used by create AND edit)
// ==========================================
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildBlogPromoContent = (blog) => {
  const blogUrl = `https://curiousteamlearning.com/blog/${blog.slug}`;
  return `<p>Excited to share our latest article: <strong>${blog.title}</strong></p><p></p><p>${blog.summary}</p><p></p><p>Read the full article here: <a href="${blogUrl}">${blogUrl}</a></p>`;
};

// Promo posts for this blog that have not gone out yet (feed or LinkedIn)
const findPendingBlogPromos = (blog) => {
  const urlPattern = escapeRegex(`/blog/${blog.slug}`);
  return Post.find({
    content: { $regex: urlPattern },
    $or: [{ "distribution.cute.status": "scheduled" }, { "distribution.linkedin.status": "scheduled" }]
  });
};

// When a scheduled blog's time changes (or it is published now), move its pending promos with it
const syncPendingBlogPromos = async (blog) => {
  const pending = await findPendingBlogPromos(blog);
  const when = blog.status === "scheduled" && blog.scheduledFor ? blog.scheduledFor : new Date();
  const content = buildBlogPromoContent(blog);
  for (const post of pending) {
    post.content = content;
    if (blog.coverImage) post.images = [blog.coverImage];
    if (post.distribution?.cute?.status === "scheduled") {
      post.scheduledFor = when;
      post.distribution.cute.scheduledFor = when;
    }
    if (post.distribution?.linkedin?.status === "scheduled") {
      post.distribution.linkedin.scheduledFor = when;
    }
    post.markModified("distribution");
    await post.save();
  }
  return pending;
};

// Posts the blog to the CuTe feed and/or LinkedIn: right away if the blog is live,
// or at the blog's publish time if it is scheduled.
const promoteBlog = async ({ userId, blog, promoteOnCute, promoteOnLinkedIn }) => {
  const result = { cute: "skipped", linkedin: "skipped" };
  if (!promoteOnCute && !promoteOnLinkedIn) return result;

  const isScheduled = blog.status === "scheduled" && blog.scheduledFor;
  const when = isScheduled ? blog.scheduledFor : null;
  const content = buildBlogPromoContent(blog);
  const images = blog.coverImage ? [blog.coverImage] : [];

  // Don't create a second pending promo for the same blog: add the networks to the existing one
  // (for a live blog, its pending promo was already moved to "now" and goes out within a minute)
  {
    const [existing] = await findPendingBlogPromos(blog);
    if (existing) {
      const due = when || new Date();
      if (promoteOnCute && existing.distribution?.cute?.status !== "scheduled") {
        existing.status = "scheduled";
        existing.scheduledFor = due;
        existing.distribution.cute = { status: "scheduled", scheduledFor: due };
      }
      if (promoteOnLinkedIn) {
        existing.distribution.linkedin = { status: "scheduled", scheduledFor: due };
      }
      existing.markModified("distribution");
      await existing.save();
      const state = isScheduled ? "scheduled" : "posting within a minute";
      return { cute: promoteOnCute ? state : "skipped", linkedin: promoteOnLinkedIn ? state : "skipped" };
    }
  }

  // LinkedIn only, right now: post straight to LinkedIn, nothing goes in the CuTe feed
  if (!promoteOnCute && !isScheduled) {
    try {
      await publishToLinkedIn({ userId, content, images });
      result.linkedin = "posted";
    } catch (err) {
      console.error("LinkedIn Promotion Error:", err);
      result.linkedin = "failed";
      result.linkedinError = err.message;
    }
    return result;
  }

  const newPost = new Post({
    userId,
    content,
    images,
    // A LinkedIn-only scheduled promo stays hidden from the feed ("scheduled" with no feed date)
    status: isScheduled || !promoteOnCute ? "scheduled" : "published",
    scheduledFor: promoteOnCute ? when : null,
    distribution: {
      cute: promoteOnCute
        ? { status: isScheduled ? "scheduled" : "posted", scheduledFor: when, publishedAt: isScheduled ? null : new Date() }
        : { status: "unselected" },
      linkedin: promoteOnLinkedIn
        ? { status: isScheduled ? "scheduled" : "posted", scheduledFor: when }
        : { status: "unselected" }
    }
  });
  await newPost.save();
  await User.findByIdAndUpdate(userId, { $push: { posts: newPost._id } });

  result.cute = promoteOnCute ? (isScheduled ? "scheduled" : "posted") : "skipped";
  result.linkedin = promoteOnLinkedIn ? (isScheduled ? "scheduled" : "posted") : "skipped";

  if (promoteOnLinkedIn && !isScheduled) {
    try {
      const urn = await publishToLinkedIn(newPost);
      newPost.distribution.linkedin.publishedAt = new Date();
      newPost.distribution.linkedin.postUrn = urn || null;
      newPost.markModified("distribution");
      await newPost.save();
    } catch (err) {
      console.error("LinkedIn Promotion Error:", err);
      newPost.distribution.linkedin.status = "failed";
      newPost.distribution.linkedin.errorLog = err.message;
      newPost.markModified("distribution");
      await newPost.save();
      result.linkedin = "failed";
      result.linkedinError = err.message;
    }
  }

  return result;
};

// ==========================================
// 11. CREATE BLOG & TRIGGER CLOUDFLARE BUILD
// ==========================================
router.post("/blogs", authenticate, requireStaff, async (req, res) => {
  try {
    const { 
      title, summary, content, coverImage, category, authorName, cta, resources,
      isScheduled, scheduledFor, 
      promoteOnCute, promoteOnLinkedIn // 🚨 NEW: Promotion Toggles
    } = req.body;

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    // 1. GENERATE SEO SLUG
    const baseSlug = slugify(title, { lower: true, strict: true });
    const uniqueId = Math.random().toString(36).substring(2, 6);
    const slug = `${baseSlug}-${uniqueId}`;
    
    // 🚨 BACKEND SCHEDULING FIREWALL
    let status = "published";
    let parsedDate = null;

    if (isScheduled && scheduledFor) {
      parsedDate = new Date(scheduledFor);
      if (parsedDate > new Date()) {
        status = "scheduled";
      }
    }


    // 2. CREATE BLOG
    const newBlog = new Blog({
      title, slug, summary, content, coverImage, category,
      authorName: authorName || user.name,
      authorId: req.userId,
      cta, status, scheduledFor: parsedDate,
      resources: cleanResources(resources)
    });
    
    await newBlog.save();

    // 🚨 3. CROSS-PROMOTION LOGIC
    const promotion = await promoteBlog({
      userId: req.userId, blog: newBlog, promoteOnCute, promoteOnLinkedIn
    });

    // 4. CLOUDFLARE BUILD (If instant)
    if (status === "published") {
      const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
      if (cloudflareWebhookUrl) {
        fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
      }
    }

    res.status(201).json({ message: status === "scheduled" ? "Blog scheduled successfully!" : "Blog published!", newBlog, promotion });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 12. EXPORT ALL BLOGS FOR CLOUDFLARE PYTHON SCRIPT
// ==========================================
router.get("/blogs/export", async (req, res) => {
  try {
    // 🚨 THE FIX: Use $ne to include older blogs that don't have the status field yet!
    // The public website never shows blogs written from demo accounts
    const { ids: testIds } = await getTestAccounts();
    const blogs = await Blog.find({ status: { $ne: "scheduled" }, ...(testIds.length ? { authorId: { $nin: testIds } } : {}) }).sort({ createdAt: -1 });
    
    const formattedBlogs = await Promise.all(blogs.map(async (blog) => {
      let currentSlug = blog.slug;
      if (!currentSlug) {
        const baseSlug = slugify(blog.title, { lower: true, strict: true });
        const uniqueId = Math.random().toString(36).substring(2, 6);
        currentSlug = `${baseSlug}-${uniqueId}`;
        blog.slug = currentSlug;
        await blog.save(); 
      }

      // 🚨 THE FIX: Fallback to createdAt if publishedAt doesn't exist on older blogs
      const dateToUse = blog.publishedAt || blog.createdAt || new Date();

      return {
        id: blog._id.toString(),
        slug: currentSlug,
        title: blog.title,
        summary: blog.summary,
        content: blog.content,
        image: blog.coverImage,
        date: dateToUse.toLocaleDateString("en-US", { year: 'numeric', month: 'long', day: 'numeric' }),
        author: blog.authorName,
        category: blog.category,
        cta: blog.cta,
        // The download button links through the API, so Drive files stay private
        resources: (blog.resources || []).map((r) => ({
          label: r.label || r.fileName,
          fileName: r.fileName,
          mimeType: r.mimeType,
          size: r.size || 0,
          url: `${API_PUBLIC_URL}/blogs/resources/${r.fileId}/download`
        }))
      };
    }));

    res.status(200).json(formattedBlogs);
  } catch (err) {
    console.error("Blog Export Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 13. GET ALL BLOGS FOR ADMIN MANAGEMENT
// ==========================================
router.get("/blogs/manage", authenticate, requireStaff, async (req, res) => {
  try {
    const blogs = await Blog.find().sort({ createdAt: -1 });
    res.status(200).json(blogs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 14. DELETE A BLOG
// ==========================================
router.delete("/blogs/:id", authenticate, requireStaff, async (req, res) => {
  try {
    await Blog.findByIdAndDelete(req.params.id);
    
    const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
    if (cloudflareWebhookUrl) {
      fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
    }
    
    res.status(200).json({ message: "Blog deleted! Rebuilding site..." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 15. UPDATE/EDIT A BLOG
// ==========================================
router.put("/blogs/:id", authenticate, requireStaff, async (req, res) => {
  try {
    const blog = await Blog.findById(req.params.id);
    if (!blog) return res.status(404).json({ error: "Blog not found" });

    // Only copy editable fields (never status/slug/dates straight from the body)
    const { title, summary, content, coverImage, category, authorName, cta, resources, isScheduled, scheduledFor, promoteOnCute, promoteOnLinkedIn } = req.body;
    const wasScheduled = blog.status === "scheduled";
    if (title !== undefined) blog.title = title;
    if (summary !== undefined) blog.summary = summary;
    if (content !== undefined) blog.content = content;
    if (coverImage !== undefined) blog.coverImage = coverImage;
    if (category !== undefined) blog.category = category;
    if (authorName !== undefined) blog.authorName = authorName;
    if (cta !== undefined) blog.cta = cta;
    if (resources !== undefined) {
      // Keep download counts from the saved copy, not the browser's
      const counts = new Map((blog.resources || []).map((r) => [r.fileId, r.downloads || 0]));
      blog.resources = cleanResources(resources).map((r) => ({ ...r, downloads: counts.get(r.fileId) || 0 }));
    }

    // Scheduling: only a blog that is not live yet can be (re)scheduled.
    // Editing a live blog never takes it off the site.
    if (blog.status === "scheduled") {
      const parsedDate = isScheduled && scheduledFor ? new Date(scheduledFor) : null;
      if (parsedDate && !isNaN(parsedDate.getTime()) && parsedDate > new Date()) {
        blog.scheduledFor = parsedDate;
      } else if (isScheduled) {
        return res.status(400).json({ error: "Please pick a future publish date and time." });
      } else {
        // Scheduling turned off: publish now
        blog.status = "published";
        blog.scheduledFor = null;
        blog.publishedAt = new Date();
      }
    }

    const updatedBlog = await blog.save();

    // Keep any promos queued for this blog in step with its (new) publish time
    if (wasScheduled) await syncPendingBlogPromos(updatedBlog);

    // Post on socials if chosen: now for a live blog, at publish time for a scheduled one
    const promotion = await promoteBlog({ userId: req.userId, blog: updatedBlog, promoteOnCute, promoteOnLinkedIn });
    
    const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
    if (cloudflareWebhookUrl) {
      fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
    }
    
    res.status(200).json({ message: "Blog updated! Rebuilding site...", updatedBlog, promotion });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;