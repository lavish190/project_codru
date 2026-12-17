// Sign-in attempt limit (U10): 10 wrong passwords per account, or 50 per IP address,
// within 15 minutes locks further tries until the 15 minutes are up.
const LoginAttempt = require("../models/loginAttemptSchema");

const MAX_PER_ACCOUNT = 10;
const MAX_PER_IP = 50;

const clientIp = (req) =>
  String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.ip || req.socket?.remoteAddress || "unknown";

const keysFor = (req, accountId) => ({
  account: accountId ? `acct:${accountId}` : null,
  ip: `ip:${clientIp(req)}`,
});

const isLocked = async ({ account, ip }) => {
  const records = await LoginAttempt.find({ key: { $in: [account, ip].filter(Boolean) } }).lean();
  return records.some((r) => (r.key === ip ? r.count >= MAX_PER_IP : r.count >= MAX_PER_ACCOUNT));
};

const recordFailure = async ({ account, ip }) => {
  await Promise.all(
    [account, ip].filter(Boolean).map((key) =>
      LoginAttempt.updateOne({ key }, { $inc: { count: 1 }, $setOnInsert: { createdAt: new Date() } }, { upsert: true }).catch(() => {})
    )
  );
};

const clearAccount = async ({ account }) => {
  if (account) await LoginAttempt.deleteOne({ key: account }).catch(() => {});
};

const LOCKED_MESSAGE = "Too many wrong tries. Please wait 15 minutes, or use \"Forgot password\".";

module.exports = { isLocked, recordFailure, clearAccount, keysFor, LOCKED_MESSAGE };
