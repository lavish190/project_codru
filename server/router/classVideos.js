const express = require("express");
const router = express.Router();
const authenticate = require("../middleware/authenticate");
const { requireAdmin } = require("../middleware/requireRole");
const ClassVideo = require("../models/classVideoSchema");
const { syncYouTubeVideos } = require("../utils/youtubeSync");

// Public list for the website build (build.py), like /blogs/export.
router.get("/class-videos/export", async (req, res) => {
  try {
    const videos = await ClassVideo.find({ hidden: false }).sort({ publishedAt: -1 }).lean();
    res.status(200).json(videos.map((v) => ({
      youtube: v.youtubeId,
      slug: v.slug,
      title: v.title,
      description: v.description,
      subject: v.subject,
      seconds: v.durationSec,
      published: v.publishedAt ? v.publishedAt.toISOString().slice(0, 10) : null,
    })));
  } catch (err) {
    console.error("Class video export error:", err);
    res.status(500).json({ error: "Could not load class videos" });
  }
});

// Admin "sync now" (the cron also does this every few hours). Rebuilds the site when something changed.
router.post("/class-videos/sync", authenticate, requireAdmin, async (req, res) => {
  try {
    const result = await syncYouTubeVideos();
    if ((result.added || result.updated || result.hidden) && process.env.CLOUDFLARE_DEPLOY_WEBHOOK) {
      fetch(process.env.CLOUDFLARE_DEPLOY_WEBHOOK, { method: "POST" }).catch(console.error);
    }
    res.status(200).json(result);
  } catch (err) {
    console.error("Class video sync error:", err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
