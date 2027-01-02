// Settings > Account > Change email. First the person proves the account is theirs (password, or
// a code sent to the email it has now), then the new email gets a code. The record of that second
// code exists only after the first step, so /confirm needs nothing else.
const express = require("express");
const bcrypt = require("bcrypt");
const User = require("../models/userSchema");
const OTP = require("../models/otpSchema");
const authenticate = require("../middleware/authenticate");
const loginLimiter = require("../utils/loginLimiter");
const transporter = require("../utils/transporter");
const otpTemplate = require("../utils/otpTemplate");
const { newCode, checkOtp } = require("../utils/otp");
const { cleanEmail, problemWithNewEmail, moveToEmail } = require("../utils/accountEmail");

const router = express.Router();

const ownerKey = (user) => `email-owner:${user._id}`;
const newEmailKey = (user, email) => `email-new:${user._id}:${email}`;

const sendCode = async (key, to) => {
  const otp = await newCode(key, to);
  await transporter.sendMail({
    from: process.env.EMAIL,
    to,
    subject: `${otp} is your code to change your CuTe Learning email`,
    html: otpTemplate(otp, { title: "Change your email", text: "Use this code to change the email of your account. Don't share it with anyone." }),
  });
};

const route = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    console.error("Change email error:", error.message);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

// A code to the email the account has now, for people without a password
router.post("/change-email/owner-code", authenticate, route(async (req, res) => {
  const problem = await problemWithNewEmail(req.user, cleanEmail(req.body?.newEmail));
  if (problem) return res.status(400).json({ error: problem });
  await sendCode(ownerKey(req.user), cleanEmail(req.user.email));
  res.json({ ok: true });
}));

// { newEmail, password } or { newEmail, ownerCode }
router.post("/change-email/start", authenticate, route(async (req, res) => {
  const email = cleanEmail(req.body?.newEmail);
  const problem = await problemWithNewEmail(req.user, email);
  if (problem) return res.status(400).json({ error: problem });

  if (req.body?.ownerCode) {
    const check = await checkOtp(ownerKey(req.user), req.body.ownerCode);
    if (!check.ok) return res.status(400).json({ error: check.message });
  } else {
    if (!req.user.password) return res.status(400).json({ error: "Your account has no password yet. Use a code instead." });
    const keys = loginLimiter.keysFor(req, req.user._id);
    if (await loginLimiter.isLocked(keys)) return res.status(429).json({ error: "Too many wrong tries. Please wait 15 minutes, or use a code." });
    if (!(await bcrypt.compare(String(req.body?.password ?? ""), req.user.password))) {
      await loginLimiter.recordFailure(keys);
      return res.status(400).json({ error: "That password isn't right." });
    }
    await loginLimiter.clearAccount(keys);
  }
  await sendCode(newEmailKey(req.user, email), email);
  res.json({ ok: true, email });
}));

router.post("/change-email/resend", authenticate, route(async (req, res) => {
  const email = cleanEmail(req.body?.newEmail);
  const key = newEmailKey(req.user, email);
  if (!(await OTP.exists({ email: key }))) return res.status(400).json({ error: "This took too long. Please start again.", startAgain: true });
  await sendCode(key, email);
  res.json({ ok: true });
}));

router.post("/change-email/confirm", authenticate, route(async (req, res) => {
  const email = cleanEmail(req.body?.newEmail);
  const check = await checkOtp(newEmailKey(req.user, email), req.body?.code);
  if (!check.ok) return res.status(400).json({ error: check.message });
  const problem = await problemWithNewEmail(req.user, email); // someone may have taken it meanwhile
  if (problem) return res.status(400).json({ error: problem });
  await moveToEmail(req.app, req.user, email);
  res.json({ email });
}));

module.exports = router;
