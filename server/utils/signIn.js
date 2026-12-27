// The one way to sign someone in. Every route that lets a person in (password, email code,
// Google, sign-up, booking, internship) calls signIn(): it remembers the device, gives back
// the login token and tells the person about the new sign-in.
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const LoginSession = require("../models/loginSessionSchema");
const { signLoginToken } = require("./authTokens");
const { recordExpiry, deviceIdOf, describeDevice, replaceOnSameDevice } = require("./sessions");
const { requestTimeZone, formatDateIn, formatTimeIn } = require("./timezone");
const sendAutoNotification = require("./notify");
const signInAlertTemplate = require("./signInAlertTemplate");
const transporter = require("./transporter");

const DAY = 24 * 60 * 60 * 1000;

const METHODS = { password: "Password", code: "Code sent by email", google: "Google", signup: "New account" };

// "This wasn't me" link in the email. It can only sign that one device out and ask for a
// password reset email, and it has its own secret, so it is never a login token.
const notMeSecret = () => `${process.env.TOKEN_SECRET}:not-me`;
const notMeKey = (sessionId) => jwt.sign({ s: String(sessionId) }, notMeSecret(), { expiresIn: "14d" });
const sessionFromNotMeKey = async (key) => {
  try {
    return await LoginSession.findById(jwt.verify(String(key || ""), notMeSecret()).s);
  } catch {
    return null;
  }
};

const appUrl = () => (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");

// Bell and push notification on the person's other devices, and an email
const alertSignIn = async (req, user, session) => {
  try {
    await sendAutoNotification(
      req.app, user._id,
      `🔑 New sign-in: ${session.device}. Not you? Tap to check your devices.`,
      "devices", user.username,
      { skipEndpoint: session.pushEndpoint }
    );

    const tz = requestTimeZone(req) || user.timeZone;
    await transporter.sendMail({
      from: process.env.EMAIL,
      to: user.email,
      subject: `New sign-in to CuTe Learning: ${session.device}`,
      html: signInAlertTemplate({
        name: user.name || user.username,
        username: user.username,
        device: session.device,
        when: `${formatDateIn(session.createdAt, tz)}, ${formatTimeIn(session.createdAt, tz)}`,
        method: METHODS[session.method],
        notMeLink: `${appUrl()}/not-me/${notMeKey(session._id)}`,
      }),
    });
  } catch (err) {
    console.error("Sign-in alert failed:", err.message);
  }
};

// method: password | code | google | signup. A new account gets its welcome email instead of an alert.
const signIn = async (req, user, { method, days = 14 }) => {
  const session = {
    _id: new mongoose.Types.ObjectId(),
    user: user._id, deviceId: deviceIdOf(req), ...describeDevice(req), method,
    createdAt: new Date(), lastActiveAt: new Date(), endedAt: null,
    expiresAt: recordExpiry(Date.now() + days * DAY), pushEndpoint: "",
  };
  await LoginSession.create(session);
  await replaceOnSameDevice(user._id, session.deviceId, session._id);

  if (method !== "signup") {
    // Not waited for: a slow mail server must not hold up the sign-in
    LoginSession.findById(session._id).select("pushEndpoint").lean()
      .then((saved) => alertSignIn(req, user, { ...session, pushEndpoint: saved?.pushEndpoint || "" }))
      .catch((err) => console.error("Sign-in alert failed:", err.message));
  }
  return signLoginToken(user, `${days}d`, session._id);
};

// A fresh token for the same device (running out, or the password was changed there)
const renewLogin = async (user, sid, days = 14) => {
  await LoginSession.updateOne({ _id: sid }, { $set: { expiresAt: recordExpiry(Date.now() + days * DAY) } });
  return signLoginToken(user, `${days}d`, sid);
};

module.exports = { signIn, renewLogin, sessionFromNotMeKey, METHODS };
