// One-time setup for the smart feed. Safe to run again: it only fills what is missing.
//
//   node scripts/backfillFeed.js --dry-run   (report only, changes nothing)
//   node scripts/backfillFeed.js             (write)
//
// Steps:
//   1. every post: hashtags, commentCount, lastActivityAt
//   2. every post: meaning fingerprint (needs SMART_FEED_ENABLED=true; downloads the
//      model from huggingface.co the first time, about 1-2 minutes)
//   3. every user's starting taste from their past likes, comments and saves
//      (only for users who have no taste yet; also logged as interactions)
require("dotenv").config();
const mongoose = require("mongoose");
require("../db/conn");

const Post = require("../models/postSchema");
const User = require("../models/userSchema");
const FeedProfile = require("../models/feedProfileSchema");
const PostInteraction = require("../models/postInteractionSchema");
const { extractHashtags, countComments, lastCommentTime } = require("../utils/postText");
const { indexPost, applyToProfile } = require("../utils/feedEngine");
const { EMBEDDING_MODEL, isEnabled } = require("../utils/embeddings");

const DRY_RUN = process.argv.includes("--dry-run");

const run = async () => {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }
  console.log(DRY_RUN ? "DRY RUN: nothing will be changed.\n" : "");

  // 1. post fields
  const posts = await Post.find().select("content title comments createdAt").lean();
  let changed = 0;
  for (const p of posts) {
    const set = { hashtags: extractHashtags(p), commentCount: countComments(p.comments), lastActivityAt: lastCommentTime(p.comments) };
    if (!DRY_RUN) await Post.updateOne({ _id: p._id }, { $set: set });
    changed++;
  }
  console.log(`1. Hashtags + comment counts: ${changed} posts ${DRY_RUN ? "would be" : ""} updated.`);

  // 2. fingerprints
  const missing = await Post.countDocuments({ embeddingModel: { $ne: EMBEDDING_MODEL } });
  if (!isEnabled()) {
    console.log(`2. Fingerprints: ${missing} posts need one, skipped because SMART_FEED_ENABLED is not "true".`);
  } else if (DRY_RUN) {
    console.log(`2. Fingerprints: ${missing} posts would get one.`);
  } else {
    let done = 0;
    const ids = await Post.find({ embeddingModel: { $ne: EMBEDDING_MODEL } }).select("_id").lean();
    for (const { _id } of ids) {
      if (await indexPost(_id)) done++;
      if (done && done % 10 === 0) console.log(`   ...${done}/${ids.length}`);
    }
    console.log(`2. Fingerprints: ${done} of ${ids.length} posts done.`);
  }

  // 3. starting taste
  const users = await User.find().select("_id savedPosts").lean();
  const allPosts = await Post.find().select("+embedding userId hashtags embeddingModel likedBy comments.user comments.createdAt comments.replies.user comments.replies.createdAt createdAt").lean();
  let built = 0;
  for (const u of users) {
    const uid = String(u._id);
    const hasProfile = await FeedProfile.exists({ userId: u._id, tasteWeight: { $gt: 0 } });
    if (hasProfile) continue;
    const actions = [];
    for (const p of allPosts) {
      if (String(p.userId) === uid) continue; // own posts don't shape taste
      if ((p.likedBy || []).some((id) => String(id) === uid)) actions.push({ p, type: "like", at: p.createdAt });
      for (const c of p.comments || []) {
        for (const item of [c, ...(c.replies || [])]) {
          if (item && String(item.user) === uid) actions.push({ p, type: "comment", at: item.createdAt || p.createdAt });
        }
      }
      if ((u.savedPosts || []).some((id) => String(id) === String(p._id))) actions.push({ p, type: "save", at: p.createdAt });
    }
    if (actions.length === 0) continue;
    built++;
    if (DRY_RUN) continue;
    actions.sort((a, b) => new Date(a.at) - new Date(b.at)); // oldest first, so fading works
    const weights = { like: 1, comment: 3, save: 4 };
    for (const a of actions) {
      const loggedBefore = await PostInteraction.exists({ userId: u._id, postId: a.p._id, type: a.type });
      if (!loggedBefore) await PostInteraction.create({ userId: u._id, postId: a.p._id, type: a.type, active: true, at: a.at });
      await applyToProfile(u._id, a.p, weights[a.type], new Date(a.at).getTime());
    }
  }
  console.log(`3. Starting taste: ${built} users ${DRY_RUN ? "would get one" : "done"}.`);

  console.log("\nFinished.");
  await mongoose.disconnect();
  process.exit(0);
};

run().catch(async (err) => {
  console.error("Backfill failed:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
