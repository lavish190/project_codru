// Problems we solve: public list for the website build + live trending, visitor counts,
// and the admin manager (dashboard "Problems").
const express = require("express");
const crypto = require("crypto");
const slugify = require("slugify");
const router = express.Router();
const authenticate = require("../middleware/authenticate");
const { requireAdmin } = require("../middleware/requireRole");
const { clientIp } = require("../utils/clientIp");
const Problem = require("../models/problemSchema");
const ProblemHit = require("../models/problemHitSchema");
const { trendScore, byTrend, dayKey, oldestKeptDay } = require("../utils/problemTrend");

// ---------- helpers ----------
const text = (v, max) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
const list = (v, maxItems, maxLen) =>
  (Array.isArray(v) ? v : String(v ?? "").split("\n"))
    .map((s) => text(s, maxLen)).filter(Boolean).slice(0, maxItems);
const AGES = ["4-6", "7-14", "15-19"];

const makeSlug = (s) => slugify(String(s || ""), { lower: true, strict: true }).slice(0, 70).replace(/-+$/, "");

// Only fields an admin may set. Counts and dates are the server's.
const cleanInput = (body = {}) => {
  const out = {
    title: text(body.title, 140),
    quote: text(body.quote, 300),
    summary: text(body.summary, 160),
    category: text(body.category, 60),
    ages: list(body.ages, 3, 10).filter((a) => AGES.includes(a)),
    signs: list(body.signs, 8, 200),
    why: text(body.why, 3000),
    howWeHelp: list(body.howWeHelp, 8, 300),
    tryAtHome: list(body.tryAtHome, 8, 300),
    tags: list(Array.isArray(body.tags) ? body.tags : String(body.tags ?? "").split(","), 20, 40),
    links: (Array.isArray(body.links) ? body.links : [])
      .map((l) => ({ label: text(l?.label, 80), url: text(l?.url, 300) }))
      // Site paths ("/blog/...") or https links only
      .filter((l) => l.label && (/^\/[^/]/.test(l.url) || /^https:\/\//.test(l.url)))
      .slice(0, 5),
    status: body.status === "published" ? "published" : "draft",
    pinned: body.pinned === true,
  };
  return out;
};

const publicShape = (p, now = new Date()) => ({
  slug: p.slug,
  title: p.title,
  quote: p.quote,
  summary: p.summary,
  category: p.category,
  ages: p.ages,
  signs: p.signs,
  why: p.why,
  howWeHelp: p.howWeHelp,
  tryAtHome: p.tryAtHome,
  tags: p.tags,
  links: p.links,
  pinned: !!p.pinned,
  published: p.publishedAt ? p.publishedAt.toISOString() : null,
  updated: p.updatedAt ? p.updatedAt.toISOString() : null,
  meToo: p.totalMeToo || 0,
  trend: Math.round(trendScore(p.daily, now) * 10) / 10,
});

// Rebuild the website a minute after the last admin change (several edits = one build).
let rebuildTimer = null;
const scheduleRebuild = () => {
  if (!process.env.CLOUDFLARE_DEPLOY_WEBHOOK) return;
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    fetch(process.env.CLOUDFLARE_DEPLOY_WEBHOOK, { method: "POST" }).catch(console.error);
  }, 60 * 1000);
};

let trendingCache = { at: 0, data: null };

// ---------- public ----------

// Full list for the website build (build.py), most trending first.
router.get("/problems/export", async (req, res) => {
  try {
    const now = new Date();
    const rows = await Problem.find({ status: "published" }).lean();
    res.status(200).json(rows.map((p) => publicShape(p, now)).sort(byTrend));
  } catch (err) {
    console.error("Problems export error:", err);
    res.status(500).json({ error: "Could not load problems" });
  }
});

// Live order for the hub page, so it re-sorts between site builds. Cached 10 minutes.
router.get("/problems/trending", async (req, res) => {
  try {
    if (!trendingCache.data || Date.now() - trendingCache.at > 10 * 60 * 1000) {
      const now = new Date();
      const rows = await Problem.find({ status: "published" }, "slug pinned publishedAt daily totalMeToo").lean();
      trendingCache = {
        at: Date.now(),
        data: rows.map((p) => ({ slug: p.slug, pinned: !!p.pinned, publishedAt: p.publishedAt,
          trend: Math.round(trendScore(p.daily, now) * 10) / 10, meToo: p.totalMeToo || 0 }))
          .sort(byTrend).map(({ publishedAt, ...r }) => r),
      };
    }
    res.set("Cache-Control", "public, max-age=300");
    res.status(200).json(trendingCache.data);
  } catch (err) {
    console.error("Problems trending error:", err);
    res.status(500).json({ error: "Could not load trending" });
  }
});

// A page view or a "This is us too" tap. Each visitor counts once per problem per day.
router.post("/problems/:slug/hit", async (req, res) => {
  try {
    const type = req.body?.type === "metoo" ? "metoo" : "view";
    const slug = makeSlug(req.params.slug);
    const today = dayKey();
    const key = crypto.createHash("sha256")
      .update(`${clientIp(req)}|${slug}|${type}|${today}|${process.env.JWT_SECRET || process.env.SECRET_KEY || "cute"}`)
      .digest("hex");
    try {
      await ProblemHit.create({ key });
    } catch (e) {
      if (e.code === 11000) return res.status(200).json({ counted: false });
      throw e;
    }

    const field = type === "metoo" ? "meToo" : "views";
    const total = type === "metoo" ? "totalMeToo" : "totalViews";
    const filter = { slug, status: "published" };
    // Bump today's row if it exists, else add it, then drop rows older than 60 days.
    const bumped = await Problem.updateOne({ ...filter, "daily.day": today },
      { $inc: { [`daily.$.${field}`]: 1, [total]: 1 } });
    if (!bumped.matchedCount) {
      const added = await Problem.updateOne({ ...filter, "daily.day": { $ne: today } },
        { $push: { daily: { day: today, views: field === "views" ? 1 : 0, meToo: field === "meToo" ? 1 : 0 } }, $inc: { [total]: 1 } });
      if (!added.matchedCount) {
        // Two first hits of the day at once: the other one added the row, so bump it.
        const retry = await Problem.updateOne({ ...filter, "daily.day": today },
          { $inc: { [`daily.$.${field}`]: 1, [total]: 1 } });
        if (!retry.matchedCount) return res.status(404).json({ error: "Problem not found" });
      }
      await Problem.updateOne({ slug }, { $pull: { daily: { day: { $lt: oldestKeptDay() } } } });
    }
    res.status(200).json({ counted: true });
  } catch (err) {
    console.error("Problem hit error:", err);
    res.status(500).json({ error: "Could not count" });
  }
});

// ---------- admin ----------

router.get("/problems/admin", authenticate, requireAdmin, async (req, res) => {
  try {
    const now = new Date();
    const rows = await Problem.find({}).sort({ updatedAt: -1 }).lean();
    res.status(200).json(rows.map((p) => ({
      _id: p._id, ...publicShape(p, now), status: p.status, totalViews: p.totalViews || 0,
      views7: (p.daily || []).filter((d) => d.day >= dayKey(new Date(now - 7 * 86400000))).reduce((s, d) => s + d.views, 0),
    })));
  } catch (err) {
    console.error("Problems admin list error:", err);
    res.status(500).json({ error: "Could not load problems" });
  }
});

router.post("/problems", authenticate, requireAdmin, async (req, res) => {
  try {
    const data = cleanInput(req.body);
    if (!data.title) return res.status(400).json({ error: "Title is required" });
    const base = makeSlug(req.body.slug || data.title) || "problem";
    let slug = base;
    for (let n = 2; await Problem.exists({ slug }); n++) slug = `${base}-${n}`;
    const doc = await Problem.create({ ...data, slug, publishedAt: data.status === "published" ? new Date() : undefined });
    trendingCache.data = null;
    if (doc.status === "published") scheduleRebuild();
    res.status(201).json({ _id: doc._id, slug: doc.slug });
  } catch (err) {
    console.error("Problem create error:", err);
    res.status(500).json({ error: "Could not save" });
  }
});

// The slug (page address) never changes after creation, so links and search results keep working.
router.put("/problems/:id", authenticate, requireAdmin, async (req, res) => {
  try {
    const doc = await Problem.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "Problem not found" });
    const data = cleanInput(req.body);
    if (!data.title) return res.status(400).json({ error: "Title is required" });
    const wasLive = doc.status === "published";
    Object.assign(doc, data);
    if (data.status === "published" && !doc.publishedAt) doc.publishedAt = new Date();
    await doc.save();
    trendingCache.data = null;
    if (wasLive || doc.status === "published") scheduleRebuild();
    res.status(200).json({ _id: doc._id, slug: doc.slug });
  } catch (err) {
    console.error("Problem update error:", err);
    res.status(500).json({ error: "Could not save" });
  }
});

router.delete("/problems/:id", authenticate, requireAdmin, async (req, res) => {
  try {
    const doc = await Problem.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: "Problem not found" });
    trendingCache.data = null;
    if (doc.status === "published") scheduleRebuild();
    res.status(200).json({ deleted: true });
  } catch (err) {
    console.error("Problem delete error:", err);
    res.status(500).json({ error: "Could not delete" });
  }
});

module.exports = router;
module.exports.cleanInput = cleanInput;
module.exports.makeSlug = makeSlug;
