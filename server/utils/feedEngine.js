// The smart CuTe feed: learns each user's taste and hands out posts 5 at a time.
//
// Order of every batch (a "waterfall"):
//   1. the user's own post from the last 10 minutes (so they see it went live)
//   2. unseen posts from people they follow (anything from the last 2 days newest first,
//      so a fresh post from someone they follow is always on top)
//   3. unseen posts from everyone else
//   -> "You're all caught up" only once there is truly nothing unseen left
//   4. revisit: posts they saw before, ones with new replies first, until every post is shown
// Inside each step posts are ranked by closeness to the user's taste, the authors and
// hashtags they engage with, and how new the post is. The same author is not shown twice
// in a row when another choice exists. Nobody gets a boost for their role.
const mongoose = require("mongoose");
const Post = require("../models/postSchema");
const User = require("../models/userSchema");
const FeedProfile = require("../models/feedProfileSchema");
const PostSeen = require("../models/postSeenSchema");
const PostInteraction = require("../models/postInteractionSchema");
const { embed, EMBEDDING_MODEL, isEnabled } = require("./embeddings");
const { postPlainText, extractHashtags, countComments, lastCommentTime } = require("./postText");
const { hiddenTestAccountIds } = require("./testAccounts");

const BATCH_SIZE = 5;
const MAX_BATCH_BYTES = 1024 * 1024; // a batch also stops early past 1 MB of data
const CANDIDATE_LIMIT = 150; // posts looked at per step when ranking
const DAY = 24 * 60 * 60 * 1000;
const TASTE_HALF_LIFE_MS = 30 * DAY; // interests halve every 30 days
const RECENCY_HALF_LIFE_MS = 3 * DAY; // a 3-day-old post counts half as "new"
const OWN_POST_PIN_MS = 10 * 60 * 1000;
const FRESH_FOLLOWED_MS = 2 * DAY; // followed posts this new skip the taste ranking
const MAX_AFFINITIES = 200;
const WEIGHTS = { like: 1, share: 2, comment: 3, save: 4 };

const isId = (v) => typeof v === "string" && /^[0-9a-fA-F]{24}$/.test(v);
const fade = (value, since, halfLife, now = Date.now()) =>
  value * Math.pow(0.5, Math.max(0, now - new Date(since || now).getTime()) / halfLife);

const normalize = (vec) => {
  const len = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  return len > 0 ? vec.map((v) => v / len) : null;
};
const dot = (a, b) => {
  if (!a || !b || a.length !== b.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

// ---------------------------------------------------------------------------
// Post data: hashtags, comment count, fingerprint
// ---------------------------------------------------------------------------

// Recomputes commentCount + lastActivityAt from the comments. Call after add/delete.
const refreshPostActivity = async (postId) => {
  try {
    const post = await Post.findById(postId).select("comments createdAt").lean();
    if (!post) return;
    await Post.updateOne({ _id: postId }, {
      $set: { commentCount: countComments(post.comments), lastActivityAt: lastCommentTime(post.comments) }
    });
  } catch (err) {
    console.error("[Feed] refreshPostActivity:", err.message);
  }
};

// Saves hashtags and (when the feed is on) the fingerprint. Never throws.
const indexPost = async (postId) => {
  try {
    const post = await Post.findById(postId).select("content title").lean();
    if (!post) return false;
    const set = { hashtags: extractHashtags(post) };
    const vector = await embed(postPlainText(post));
    if (vector) {
      set.embedding = vector;
      set.embeddingModel = EMBEDDING_MODEL;
    } else if (!postPlainText(post)) {
      set.embeddingModel = EMBEDDING_MODEL; // image-only post: nothing to read, don't retry
    }
    await Post.updateOne({ _id: postId }, { $set: set });
    return Boolean(vector);
  } catch (err) {
    console.error("[Feed] indexPost:", err.message);
    return false;
  }
};

// Runs in the background after a create/edit, so the user never waits for it.
const queueIndexPost = (postId) => {
  setImmediate(() => { indexPost(postId); });
};

// Every 10 minutes: posts with no fingerprint yet (or from an older model).
let indexJobRunning = false;
const indexMissingPosts = async (limit = 25) => {
  if (!isEnabled() || indexJobRunning) return 0;
  indexJobRunning = true;
  let done = 0;
  try {
    const posts = await Post.find({ embeddingModel: { $ne: EMBEDDING_MODEL } }).select("_id").sort({ createdAt: -1 }).limit(limit).lean();
    for (const p of posts) if (await indexPost(p._id)) done++;
  } finally {
    indexJobRunning = false;
  }
  return done;
};

// ---------------------------------------------------------------------------
// Taste: likes, comments, saves and shares
// ---------------------------------------------------------------------------

const bumpAffinity = (list, key, amount, now) => {
  const items = (list || []).map((a) => ({ key: a.key, score: fade(a.score, a.updatedAt, TASTE_HALF_LIFE_MS, now), updatedAt: new Date(now) }));
  const found = items.find((a) => a.key === key);
  if (found) found.score = Math.max(0, found.score + amount);
  else if (amount > 0) items.push({ key, score: amount, updatedAt: new Date(now) });
  return items.filter((a) => a.score > 0.01).sort((a, b) => b.score - a.score).slice(0, MAX_AFFINITIES);
};

// Moves the user's taste toward (or, when undone, away from) a post.
const applyToProfile = async (userId, post, weight, now = Date.now()) => {
  const profile = (await FeedProfile.findOne({ userId })) || new FeedProfile({ userId });
  profile.authorAffinity = bumpAffinity(profile.authorAffinity, String(post.userId), weight, now);
  for (const tag of post.hashtags || []) {
    profile.hashtagAffinity = bumpAffinity(profile.hashtagAffinity, tag, weight, now);
  }
  if (post.embedding && post.embedding.length) {
    const sameModel = profile.tasteModel === post.embeddingModel && profile.taste && profile.taste.length === post.embedding.length;
    const oldWeight = sameModel ? fade(profile.tasteWeight || 0, profile.tasteUpdatedAt, TASTE_HALF_LIFE_MS, now) : 0;
    const base = sameModel ? profile.taste.map((v) => v * oldWeight) : new Array(post.embedding.length).fill(0);
    const mixed = base.map((v, i) => v + weight * post.embedding[i]);
    const newWeight = oldWeight + weight;
    if (newWeight <= 0.01) {
      profile.taste = undefined;
      profile.tasteWeight = 0;
    } else {
      profile.taste = normalize(mixed) || undefined;
      profile.tasteWeight = newWeight;
    }
    profile.tasteModel = post.embeddingModel;
    profile.tasteUpdatedAt = new Date(now);
  }
  await profile.save();
};

// Records a like/comment/save/share (active=true) or its undo (active=false). Own posts
// are logged but don't shape taste. Never throws; call without await.
const recordInteraction = async (userId, postId, type, active = true) => {
  try {
    if (!WEIGHTS[type] || !userId || !postId) return;
    // a share counts once a day per post, so copying a link repeatedly doesn't inflate it
    if (type === "share") {
      const recent = await PostInteraction.exists({ userId, postId, type, at: { $gte: new Date(Date.now() - DAY) } });
      if (recent) return;
    }
    await PostInteraction.create({ userId, postId, type, active });
    const post = await Post.findById(postId).select("+embedding userId hashtags embeddingModel").lean();
    if (!post || String(post.userId) === String(userId)) return;
    await applyToProfile(userId, post, active ? WEIGHTS[type] : -WEIGHTS[type]);
  } catch (err) {
    console.error("[Feed] recordInteraction:", err.message);
  }
};

// ---------------------------------------------------------------------------
// Seen
// ---------------------------------------------------------------------------

const markSeen = async (userId, postIds) => {
  const ids = [...new Set((postIds || []).filter(isId))].slice(0, 50);
  if (ids.length === 0) return 0;
  const posts = await Post.find({ _id: { $in: ids } }).select("commentCount").lean();
  const now = new Date();
  if (posts.length === 0) return 0;
  await PostSeen.bulkWrite(posts.map((p) => ({
    updateOne: {
      filter: { userId, postId: p._id },
      update: { $set: { lastSeenAt: now, commentCountAtSeen: p.commentCount || 0 }, $setOnInsert: { firstSeenAt: now } },
      upsert: true
    }
  })), { ordered: false });
  return posts.length;
};

// ---------------------------------------------------------------------------
// Building a batch
// ---------------------------------------------------------------------------

const visibleFilter = (bannedIds) => ({
  status: { $ne: "scheduled" },
  ...(bannedIds.length ? { userId: { $nin: bannedIds } } : {})
});

const scorePost = (post, ctx, now) => {
  const recency = Math.pow(0.5, Math.max(0, now - new Date(post.createdAt).getTime()) / RECENCY_HALF_LIFE_MS);
  const similarity = ctx.taste && post.embeddingModel === ctx.tasteModel ? Math.max(0, dot(ctx.taste, post.embedding)) : 0;
  const author = ctx.authorScore.get(String(post.userId)) || 0;
  const tags = (post.hashtags || []).reduce((s, t) => Math.max(s, ctx.tagScore.get(t) || 0), 0);
  return { score: recency + 1.2 * similarity + 0.6 * author + 0.4 * tags, similarity };
};

// Picks up to n posts, best first, without the same author twice in a row if avoidable.
const pickDiverse = (ranked, n, lastAuthor) => {
  const pool = [...ranked];
  const out = [];
  let prev = lastAuthor;
  while (out.length < n && pool.length) {
    let i = pool.findIndex((p) => String(p.userId) !== prev);
    if (i === -1) i = 0;
    const [p] = pool.splice(i, 1);
    out.push(p);
    prev = String(p.userId);
  }
  return out;
};

const rankStep = async (filter, ctx, now) => {
  const candidates = await Post.find(filter)
    .select("+embedding userId createdAt hashtags embeddingModel commentCount lastActivityAt")
    .sort({ createdAt: -1 })
    .limit(CANDIDATE_LIMIT)
    .lean();
  return candidates
    .map((p) => ({ ...p, ...scorePost(p, ctx, now) }))
    .sort((a, b) => b.score - a.score);
};

const buildContext = async (userId, now) => {
  const [profile, user, banned, seenRows] = await Promise.all([
    FeedProfile.findOne({ userId }).lean(),
    User.findById(userId).select("following isTestAccount").lean(),
    User.find({ isBanned: true }).distinct("_id"),
    PostSeen.find({ userId }).select("postId lastSeenAt commentCountAtSeen").lean()
  ]);
  // Demo accounts' posts are left out, except for the demo accounts themselves
  const bannedIds = [...banned, ...(await hiddenTestAccountIds(user))];
  const authorScore = new Map();
  const tagScore = new Map();
  const toScores = (list, map) => {
    const faded = (list || []).map((a) => [a.key, fade(a.score, a.updatedAt, TASTE_HALF_LIFE_MS, now)]);
    const max = faded.reduce((m, [, s]) => Math.max(m, s), 0);
    for (const [k, s] of faded) if (max > 0) map.set(k, Math.log1p(s) / Math.log1p(max));
  };
  toScores(profile?.authorAffinity, authorScore);
  toScores(profile?.hashtagAffinity, tagScore);
  return {
    taste: profile?.taste && profile.taste.length ? profile.taste : null,
    tasteModel: profile?.tasteModel || null,
    authorScore,
    tagScore,
    following: (user?.following || []).map(String),
    bannedIds,
    seen: new Map(seenRows.map((r) => [String(r.postId), r]))
  };
};

// Adds the shown data for each picked post: author, counts, the most-liked comment,
// likedBy as ids, distribution only for the author. No full comment threads.
const hydrate = async (picked, userId) => {
  if (picked.length === 0) return [];
  const ids = picked.map((p) => p._id);
  const docs = await Post.find({ _id: { $in: ids } })
    .select("userId content images title slug createdAt likes likedBy commentCount lastActivityAt distribution status comments")
    .populate("userId", "name username photo")
    .populate("comments.user", "name username photo")
    .lean();
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  return picked.map((p) => {
    const d = byId.get(String(p._id));
    if (!d) return null;
    const top = (d.comments || []).slice().sort((a, b) => (b.likedBy?.length || 0) - (a.likedBy?.length || 0))[0];
    const own = String(d.userId?._id) === String(userId);
    return {
      _id: d._id,
      userId: d.userId,
      content: d.content,
      images: d.images,
      title: d.title,
      slug: d.slug,
      createdAt: d.createdAt,
      status: d.status,
      likes: d.likes,
      likedBy: (d.likedBy || []).map(String),
      commentCount: d.commentCount ?? countComments(d.comments),
      topComment: top ? { _id: top._id, text: String(top.text || "").slice(0, 300), user: top.user, likes: top.likedBy?.length || 0 } : null,
      commentsPartial: true,
      ...(own ? { distribution: d.distribution } : {}),
      feedReason: p.feedReason,
      nudge: p.nudge || null
    };
  }).filter(Boolean);
};

// Gives one post per batch a gentle nudge, only when it is true.
const addNudge = (picked, ctx) => {
  const withNewReplies = picked.find((p) => {
    if (p.feedReason !== "revisit") return false;
    const seen = ctx.seen.get(String(p._id));
    return seen && (p.commentCount || 0) > (seen.commentCountAtSeen || 0);
  });
  if (withNewReplies) {
    const n = withNewReplies.commentCount - (ctx.seen.get(String(withNewReplies._id)).commentCountAtSeen || 0);
    withNewReplies.nudge = { type: "new_replies", text: `🔥 ${n} new ${n === 1 ? "reply" : "replies"} since you last saw this` };
    return;
  }
  const quiet = picked.find((p) => p.feedReason !== "revisit" && p.feedReason !== "own" && (p.commentCount || 0) === 0);
  if (quiet) {
    quiet.nudge = { type: "first_comment", text: "💬 Be the first to share your thoughts" };
    return;
  }
  const close = picked.find((p) => p.feedReason !== "own" && p.similarity >= 0.88);
  if (close) close.nudge = { type: "save", text: "🔖 Close to posts you like. Save it for later?" };
};

// Returns { posts, caughtUp, end }.
//   caughtUp: nothing unseen is left anywhere (the divider goes before the first "revisit" post)
//   end: every post has now been shown in this session
const nextBatch = async (userId, shownIds = []) => {
  const now = Date.now();
  const uid = new mongoose.Types.ObjectId(String(userId));
  const ctx = await buildContext(uid, now);
  const shown = new Set(shownIds.filter(isId));
  const excludeUnseen = [...new Set([...shown, ...ctx.seen.keys()])].map((id) => new mongoose.Types.ObjectId(id));
  const base = visibleFilter(ctx.bannedIds);
  const picked = [];
  const lastAuthor = () => (picked.length ? String(picked[picked.length - 1].userId) : null);
  const take = (list, reason, n) => {
    for (const p of pickDiverse(list, n, lastAuthor())) {
      picked.push({ ...p, feedReason: reason });
      shown.add(String(p._id));
    }
  };
  const notPicked = () => [...shown].map((id) => new mongoose.Types.ObjectId(id));

  // 1. own fresh post
  const own = await Post.findOne({
    ...base, userId: uid, _id: { $nin: excludeUnseen }, createdAt: { $gte: new Date(now - OWN_POST_PIN_MS) }
  }).select("+embedding userId createdAt hashtags embeddingModel commentCount").sort({ createdAt: -1 }).lean();
  if (own) take([{ ...own, similarity: 0 }], "own", 1);

  // 2. unseen from people they follow (their own older posts count here too)
  if (picked.length < BATCH_SIZE) {
    const followIds = [...ctx.following, String(uid)].filter(isId).map((id) => new mongoose.Types.ObjectId(id));
    const ranked = await rankStep({
      ...base, _id: { $nin: [...excludeUnseen, ...notPicked()] },
      userId: { $in: followIds, ...(ctx.bannedIds.length ? { $nin: ctx.bannedIds } : {}) }
    }, ctx, now);
    const isFresh = (p) => now - new Date(p.createdAt).getTime() < FRESH_FOLLOWED_MS;
    const fresh = ranked.filter(isFresh).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    for (const p of fresh.slice(0, BATCH_SIZE - picked.length)) { // in time order, same author allowed
      picked.push({ ...p, feedReason: "followed" });
      shown.add(String(p._id));
    }
    take(ranked.filter((p) => !isFresh(p)), "followed", BATCH_SIZE - picked.length);
  }

  // 3. unseen from everyone else
  if (picked.length < BATCH_SIZE) {
    const followIds = [...ctx.following, String(uid)].filter(isId).map((id) => new mongoose.Types.ObjectId(id));
    const ranked = await rankStep({
      status: base.status, _id: { $nin: [...excludeUnseen, ...notPicked()] },
      userId: { $nin: [...followIds, ...ctx.bannedIds] }
    }, ctx, now);
    take(ranked, "discover", BATCH_SIZE - picked.length);
  }

  // Is anything unseen left after this batch?
  const unseenLeft = await Post.countDocuments({ ...base, _id: { $nin: [...excludeUnseen, ...notPicked()] } });
  const caughtUp = unseenLeft === 0;

  // 4. revisit seen posts: new replies first, then the usual ranking
  if (caughtUp && picked.length < BATCH_SIZE) {
    const seenIds = [...ctx.seen.keys()].filter((id) => !shown.has(id)).map((id) => new mongoose.Types.ObjectId(id));
    if (seenIds.length) {
      const ranked = await rankStep({ ...base, _id: { $in: seenIds } }, ctx, now);
      const withReplies = (p) => {
        const s = ctx.seen.get(String(p._id));
        return s && (p.commentCount || 0) > (s.commentCountAtSeen || 0) ? 1 : 0;
      };
      ranked.sort((a, b) => withReplies(b) - withReplies(a) || b.score - a.score);
      take(ranked, "revisit", BATCH_SIZE - picked.length);
    }
  }

  addNudge(picked, ctx);
  let posts = await hydrate(picked, uid);

  // stop early if a batch somehow gets very large
  let bytes = 0;
  posts = posts.filter((p, i) => {
    bytes += Buffer.byteLength(JSON.stringify(p));
    return i === 0 || bytes <= MAX_BATCH_BYTES;
  });

  let end = false;
  if (caughtUp) {
    const totalVisible = await Post.countDocuments(base);
    end = shown.size >= totalVisible || posts.length === 0;
  }

  FeedProfile.updateOne({ userId: uid }, { $set: { lastFeedLoadAt: new Date(now) }, $setOnInsert: { userId: uid } }, { upsert: true })
    .catch((err) => console.error("[Feed] lastFeedLoadAt:", err.message));

  return { posts, caughtUp, end };
};

// "Anything new since I loaded?": posts by others, published after `since`, not seen yet.
const countNewSince = async (userId, since) => {
  const when = new Date(since);
  if (isNaN(when.getTime())) return 0;
  const uid = new mongoose.Types.ObjectId(String(userId));
  const [banned, seenIds, viewer] = await Promise.all([
    User.find({ isBanned: true }).distinct("_id"),
    PostSeen.find({ userId: uid, lastSeenAt: { $gte: when } }).distinct("postId"),
    User.findById(uid).select("isTestAccount").lean()
  ]);
  const bannedIds = [...banned, ...(await hiddenTestAccountIds(viewer))];
  return Post.countDocuments({
    status: { $ne: "scheduled" },
    createdAt: { $gt: when },
    userId: { $nin: [uid, ...bannedIds] },
    _id: { $nin: seenIds }
  });
};

module.exports = {
  BATCH_SIZE,
  WEIGHTS,
  nextBatch,
  countNewSince,
  markSeen,
  recordInteraction,
  applyToProfile,
  refreshPostActivity,
  indexPost,
  queueIndexPost,
  indexMissingPosts,
  // for tests
  _internal: { scorePost, pickDiverse, fade, normalize, dot, bumpAffinity }
};
