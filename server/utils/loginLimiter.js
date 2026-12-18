// Sign-in attempt limit (U10, RC1).
// Wrong passwords are counted per account + IP pair and per IP, for 15 minutes:
//   - 10 wrong tries for one account from one IP lock that pair only, so a stranger
//     typing wrong passwords for your account can't lock you out on your own device;
//   - 50 wrong tries from one IP (any accounts) lock that IP.
// The IP comes from utils/clientIp.js, which can't be faked by the browser (RC2).
const LoginAttempt = require("../models/loginAttemptSchema");
const { clientIp } = require("./clientIp");

const MAX_PER_ACCOUNT_IP = 10;
const MAX_PER_IP = 50;

const keysFor = (req, accountId) => {
  const ip = clientIp(req);
  return {
    account: accountId ? `acctip:${accountId}:${ip}` : null,
    ip: `ip:${ip}`,
  };
};

const isLocked = async ({ account, ip }) => {
  const records = await LoginAttempt.find({ key: { $in: [account, ip].filter(Boolean) } }).lean();
  return records.some((r) => (r.key === ip ? r.count >= MAX_PER_IP : r.count >= MAX_PER_ACCOUNT_IP));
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
