// Signed-in devices, switching accounts on a shared device, and the optional PIN.
const express = require("express");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const User = require("../models/userSchema");
const LoginSession = require("../models/loginSessionSchema");
const LoginAttempt = require("../models/loginAttemptSchema");
const authenticate = require("../middleware/authenticate");
const { endSessions } = require("../utils/sessions");
const { renewLogin, sessionFromNotMeKey, METHODS } = require("../utils/signIn");
const { signResetToken } = require("../utils/authTokens");
const { resetPasswordTemplate } = require("../utils/resetPasswordTemplate");
const transporter = require("../utils/transporter");

const router = express.Router();

const DAY = 24 * 60 * 60 * 1000;
const RENEW_BELOW = 7 * DAY;

// ==========================================
// MANAGE DEVICES
// ==========================================
router.get("/devices", authenticate, async (req, res) => {
  try {
    const sessions = await LoginSession.find({ user: req.userId, endedAt: null, expiresAt: { $gt: new Date() } })
      .sort({ lastActiveAt: -1 }).lean();
    const devices = sessions.map((s) => ({
      id: String(s._id),
      device: s.device || "A browser",
      kind: s.kind,
      method: METHODS[s.method] || "",
      signedInAt: s.createdAt,
      lastActiveAt: s.lastActiveAt,
      current: String(s._id) === req.sid,
    }));
    devices.sort((a, b) => Number(b.current) - Number(a.current)); // this device first
    res.json({ devices });
  } catch (err) {
    console.error("Devices error:", err);
    res.status(500).json({ error: "Could not load your devices." });
  }
});

router.post("/devices/sign-out-others", authenticate, async (req, res) => {
  try {
    const count = await endSessions(req.app, { user: req.userId, _id: { $ne: new mongoose.Types.ObjectId(req.sid) } });
    res.json({ count });
  } catch (err) {
    console.error("Sign out others error:", err);
    res.status(500).json({ error: "Could not sign out your other devices." });
  }
});

router.delete("/devices/:id", authenticate, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Device not found." });
    // Only ever the person's own devices. One that is signed out already is fine too.
    await endSessions(req.app, { _id: req.params.id, user: req.userId });
    res.json({ ok: true });
  } catch (err) {
    console.error("Sign out device error:", err);
    res.status(500).json({ error: "Could not sign out that device." });
  }
});

// ==========================================
// "THIS WASN'T ME" (button in the sign-in email)
// ==========================================
// Opening the link only shows the sign-in: mail apps open links by themselves to check them.
router.get("/not-me/:key", async (req, res) => {
  try {
    const session = await sessionFromNotMeKey(req.params.key);
    const user = session && (await User.findById(session.user).select("username").lean());
    if (!user) return res.status(404).json({ error: "This link is old or not complete." });
    res.json({ username: user.username, device: session.device, signedInAt: session.createdAt, ended: !!session.endedAt });
  } catch (err) {
    console.error("Not me error:", err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

router.post("/not-me/:key", async (req, res) => {
  try {
    const session = await sessionFromNotMeKey(req.params.key);
    const user = session && (await User.findById(session.user));
    if (!user) return res.status(404).json({ error: "This link is old or not complete." });

    await endSessions(req.app, { _id: session._id });

    // One password email per 10 minutes, however often the button is pressed
    const mark = await LoginSession.updateOne(
      { _id: session._id, $or: [{ notMeAt: null }, { notMeAt: { $lt: new Date(Date.now() - 10 * 60 * 1000) } }] },
      { $set: { notMeAt: new Date() } }
    );
    let emailed = true;
    if (mark.modifiedCount) {
      const base = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
      try {
        await transporter.sendMail({
          from: process.env.EMAIL,
          to: user.email,
          subject: "Change your CuTe Learning password",
          html: resetPasswordTemplate(user.name || user.username, `${base}/forget-password/${signResetToken(user)}`),
        });
      } catch {
        emailed = false;
        await LoginSession.updateOne({ _id: session._id }, { $set: { notMeAt: null } });
      }
    }
    res.json({ ok: true, emailed });
  } catch (err) {
    console.error("Not me error:", err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// ==========================================
// SWITCHING ACCOUNTS
// ==========================================
// The PIN keeps a child from opening a parent's account by a tap. It is counted per account:
// 5 wrong tries lock it for 15 minutes (LoginAttempt records remove themselves).
const PIN_TRIES = 5;
const pinKey = (userId) => `pin:${userId}`;

// null when the PIN is right, otherwise what to answer
const checkPin = async (userId, pin) => {
  const key = pinKey(userId);
  const tries = await LoginAttempt.findOne({ key }).lean();
  if (tries && tries.count >= PIN_TRIES) {
    return { status: 429, error: "Too many wrong tries. Please wait 15 minutes, or sign in with your password." };
  }
  const { pinHash } = await User.findById(userId).select("+pinHash").lean();
  if (pinHash && (await bcrypt.compare(String(pin ?? ""), pinHash))) {
    await LoginAttempt.deleteOne({ key });
    return null;
  }
  await LoginAttempt.updateOne({ key }, { $inc: { count: 1 }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  return { status: 400, error: "That PIN isn't right. Please try again." };
};

const freshToken = (req) =>
  req.exp * 1000 - Date.now() < RENEW_BELOW ? renewLogin(req.user, req.sid) : null;

// Called with the token of the account to open: still signed in? PIN needed?
router.post("/accounts/open", authenticate, async (req, res) => {
  try {
    if (req.user.hasPin) {
      if (!req.body?.pin) return res.status(423).json({ needsPin: true });
      const wrong = await checkPin(req.userId, req.body.pin);
      if (wrong) return res.status(wrong.status).json({ needsPin: true, error: wrong.error });
    }
    res.json({ ok: true, newToken: await freshToken(req) });
  } catch (err) {
    console.error("Open account error:", err);
    res.status(500).json({ error: "Could not open that account. Please try again." });
  }
});

// Keeps the other accounts on a shared device signed in while the device is being used
router.post("/accounts/renew", authenticate, async (req, res) => {
  try {
    res.json({ newToken: await freshToken(req), hasPin: !!req.user.hasPin, name: req.user.name, photo: req.user.photo || "", role: req.user.role });
  } catch (err) {
    res.status(500).json({ error: "Server error" });
  }
});

// Set, change or remove the PIN. Changing it needs the current PIN, except in the first
// 15 minutes after a sign-in: that is how someone who forgot it gets a new one.
router.post("/account-pin", authenticate, async (req, res) => {
  try {
    const pin = req.body?.pin === null || req.body?.pin === "" ? null : String(req.body?.pin ?? "");
    if (pin !== null && !/^\d{4}$/.test(pin)) return res.status(400).json({ error: "A PIN has 4 digits." });

    if (req.user.hasPin) {
      const session = await LoginSession.findById(req.sid).select("createdAt").lean();
      const justSignedIn = session && Date.now() - new Date(session.createdAt).getTime() < 15 * 60 * 1000;
      if (!justSignedIn) {
        if (!req.body?.currentPin) return res.status(423).json({ needsPin: true, error: "Please enter your current PIN." });
        const wrong = await checkPin(req.userId, req.body.currentPin);
        if (wrong) return res.status(wrong.status).json({ needsPin: true, error: wrong.error });
      }
    }

    await User.updateOne(
      { _id: req.userId },
      pin ? { $set: { hasPin: true, pinHash: await bcrypt.hash(pin, 10) } } : { $set: { hasPin: false }, $unset: { pinHash: 1 } }
    );
    await LoginAttempt.deleteOne({ key: pinKey(req.userId) });
    res.json({ hasPin: !!pin });
  } catch (err) {
    console.error("PIN error:", err);
    res.status(500).json({ error: "Could not save your PIN." });
  }
});

module.exports = router;
