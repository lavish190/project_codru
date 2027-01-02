const crypto = require("crypto");
const OTP = require("../models/otpSchema");

const OTP_LENGTH = 6;
const MAX_OTP_ATTEMPTS = 5;

// 6-digit code from a secure random source
const generateOtp = () => crypto.randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, "0");

// Big Bro admin-toggle codes are mailed to the master inbox and tied to one target user
const bigBroOtpKey = (username) => `bigbro:${String(username || "").toLowerCase()}`;

// Short-lived marker saved after /verify-email succeeds; /register reads it
const emailVerifiedKey = (email) => `verified:${String(email || "").toLowerCase().trim()}`;

/**
 * The code to send for `key`, good for 15 minutes from now. "Send again" gives the same code
 * while nobody has tried it, so it doesn't matter which of the two emails arrives first.
 */
const newCode = async (key, sentTo) => {
  const same = await OTP.findOneAndUpdate(
    { email: key, attempts: 0 },
    { $set: { createdAt: new Date(), undelivered: false } },
    { sort: { createdAt: -1 } }
  );
  if (same) return same.otp;
  const otp = generateOtp();
  await OTP.deleteMany({ email: key });
  await OTP.create({ email: key, otp, ...(sentTo ? { sentTo } : {}) });
  return otp;
};

// The code was right: /register may make an account with this email for the next 30 minutes.
// Records go 15 minutes after createdAt, so that is set 15 minutes ahead.
const markEmailVerified = async (email) => {
  await OTP.deleteMany({ email: emailVerifiedKey(email) });
  await OTP.create({ email: emailVerifiedKey(email), otp: "verified", createdAt: new Date(Date.now() + 15 * 60 * 1000) });
};

/**
 * Checks a code for `key` (normally the email). On success the code is deleted so it
 * can't be reused. Every try is counted; after MAX_OTP_ATTEMPTS wrong tries the code
 * is deleted and a new one must be requested.
 * Returns { ok: true } or { ok: false, message }.
 */
const checkOtp = async (key, code) => {
  // Count the try before comparing, atomically, so parallel guesses can't get more than
  // MAX_OTP_ATTEMPTS tries at one code.
  const record = await OTP.findOneAndUpdate(
    { email: key, attempts: { $lt: MAX_OTP_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: "after" }
  );
  if (!record) {
    return { ok: false, message: "This code is old or not valid any more. Please ask for a new one." };
  }

  const given = String(code ?? "").trim();
  const expected = String(record.otp);
  const matches =
    given.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));

  if (matches) {
    await OTP.deleteMany({ email: key });
    return { ok: true };
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await OTP.deleteMany({ email: key });
    return { ok: false, message: "Too many wrong tries. Please ask for a new code." };
  }
  const left = MAX_OTP_ATTEMPTS - record.attempts;
  return { ok: false, message: `That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.` };
};

module.exports = { generateOtp, newCode, markEmailVerified, checkOtp, bigBroOtpKey, emailVerifiedKey, OTP_LENGTH, MAX_OTP_ATTEMPTS };
