// Smart feed routes. Switched on with SMART_FEED_ENABLED=true in the server env;
// while it is off the app keeps using the old GET /posts feed.
const express = require("express");
const authenticate = require("../middleware/authenticate");
const Post = require("../models/postSchema");
const { nextBatch, countNewSince, markSeen, recordInteraction } = require("../utils/feedEngine");

const router = express.Router();
const feedOn = () => process.env.SMART_FEED_ENABLED === "true";
const isId = (v) => typeof v === "string" && /^[0-9a-fA-F]{24}$/.test(v);

// Lets the app know which feed to use.
router.get("/feed/config", authenticate, (req, res) => {
  res.json({ enabled: feedOn(), batchSize: 5 });
});

// Next 5 posts. Body: { shown: [ids already on screen this session] }
router.post("/feed/batch", authenticate, async (req, res) => {
  if (!feedOn()) return res.status(404).json({ enabled: false });
  try {
    const shown = Array.isArray(req.body?.shown) ? req.body.shown.filter(isId).slice(0, 1000) : [];
    const result = await nextBatch(req.userId, shown);
    res.json(result);
  } catch (err) {
    console.error("[Feed] batch error:", err);
    res.status(500).json({ error: "Could not load the feed" });
  }
});

// Posts the user really looked at. Body: { postIds: [...] } (up to 50)
router.post("/feed/seen", authenticate, async (req, res) => {
  if (!feedOn()) return res.status(204).end();
  try {
    const ids = Array.isArray(req.body?.postIds) ? req.body.postIds : [];
    await markSeen(req.userId, ids);
    res.status(204).end();
  } catch (err) {
    console.error("[Feed] seen error:", err.message);
    res.status(500).json({ error: "Could not save" });
  }
});

// "Anything new since I loaded?" ?since=<ISO time>
router.get("/feed/new", authenticate, async (req, res) => {
  if (!feedOn()) return res.json({ count: 0 });
  try {
    res.json({ count: await countNewSince(req.userId, req.query.since) });
  } catch (err) {
    res.json({ count: 0 });
  }
});

// The share button (copy link) tells the server, so shares count toward taste.
router.post("/posts/:postId/share", authenticate, async (req, res) => {
  const { postId } = req.params;
  if (!isId(postId)) return res.status(404).json({ error: "Post not found" });
  const exists = await Post.exists({ _id: postId });
  if (!exists) return res.status(404).json({ error: "Post not found" });
  recordInteraction(req.userId, postId, "share", true);
  res.status(204).end();
});

module.exports = router;
