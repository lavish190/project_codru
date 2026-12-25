// "Refresh demo" button in the Admissions Desk: reruns scripts/seedDemoAccounts.js for the
// demo accounts it was last run for, so class dates are fresh just before a parent demo.
// Admins and active counselors only. It only refreshes an existing demo (the script must
// have been run once on the server), only for accounts still marked as test accounts, and
// one run at a time. Nothing is sent to anyone (the script sends no mail or messages).
const express = require("express");
const path = require("path");
const { execFile } = require("child_process");
const mongoose = require("mongoose");
const authenticate = require("../middleware/authenticate");
const requireCounselor = require("../middleware/requireCounselor");
const User = require("../models/userSchema");

const router = express.Router();
const SCRIPT = path.join(__dirname, "../scripts/seedDemoAccounts.js");
const MIN_GAP_MS = 60 * 1000; // a double tap shouldn't run it twice
let running = false;
let lastRunAt = 0;

const manifest = () => mongoose.connection.collection("demo_seed_runs").findOne({ _id: "demo-accounts" });

// Who the demo is for, if it can be refreshed
const demoAccounts = async () => {
  const m = await manifest();
  if (!m || !m.usernames) return { ok: false, reason: "The demo data hasn't been set up on this server yet." };
  const { student, teacher, parent } = m.usernames;
  const users = await User.find({ username: { $in: [student, teacher, parent] } }).select("username isTestAccount isAdmin").lean();
  const fine = [student, teacher, parent].every((u) => users.some((x) => x.username === u && x.isTestAccount && !x.isAdmin));
  if (!fine) return { ok: false, reason: "One of the demo accounts is no longer a test account." };
  return { ok: true, usernames: { student, teacher, parent }, seededAt: m.seededAt };
};

router.get("/api/demo-seed/status", authenticate, requireCounselor, async (req, res) => {
  try {
    const demo = await demoAccounts();
    res.json({ available: demo.ok, reason: demo.reason, seededAt: demo.seededAt || null, usernames: demo.usernames || null, running });
  } catch (err) {
    console.error("[DemoSeed] status:", err);
    res.status(500).json({ error: "Couldn't check the demo data." });
  }
});

router.post("/api/demo-seed/refresh", authenticate, requireCounselor, async (req, res) => {
  if (running) return res.status(409).json({ error: "The demo is already being refreshed. Give it a few seconds." });
  if (Date.now() - lastRunAt < MIN_GAP_MS) return res.status(429).json({ error: "The demo was refreshed a moment ago." });
  let demo;
  try {
    demo = await demoAccounts();
  } catch (err) {
    console.error("[DemoSeed] check:", err);
    return res.status(500).json({ error: "Couldn't check the demo data." });
  }
  if (!demo.ok) return res.status(400).json({ error: demo.reason });

  running = true;
  lastRunAt = Date.now();
  const { student, teacher, parent } = demo.usernames;
  console.log(`[DemoSeed] Refresh started by @${req.user.username}`);
  // Its own process, like running it by hand: the script opens and closes its own DB connection
  execFile(process.execPath, [SCRIPT, "--student", student, "--teacher", teacher, "--parent", parent],
    { cwd: path.join(__dirname, ".."), timeout: 2 * 60 * 1000, maxBuffer: 1024 * 1024 },
    async (err, stdout, stderr) => {
      running = false;
      if (err) {
        const why = String(stderr || err.message || "").trim().split("\n").pop();
        console.error(`[DemoSeed] Refresh failed: ${why}`);
        return res.status(500).json({ error: `Refresh failed: ${why || "unknown error"}` });
      }
      const m = await manifest().catch(() => null);
      console.log(`[DemoSeed] Refresh done for @${student}, @${teacher}, @${parent}`);
      res.json({ message: "Demo refreshed. Class dates now start from today.", seededAt: m?.seededAt || new Date(), usernames: demo.usernames });
    });
});

module.exports = router;
