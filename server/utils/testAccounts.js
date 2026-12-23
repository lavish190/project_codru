// ==========================================
// TEST ACCOUNTS (user.isTestAccount, set by scripts/seedDemoAccounts.js)
// Demo accounts are for showing families how the app works. Staff screens (Admissions
// Desk, CRM tasks, student lists), search and the feed leave them and everything they
// own out. The test accounts still see each other, so a demo works end to end.
// ==========================================
const User = require("../models/userSchema");

const CACHE_MS = 60 * 1000;
let cached = null;
let cachedAt = 0;

const getTestAccounts = async () => {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  const users = await User.find({ isTestAccount: true }).select("_id username").lean();
  cached = { ids: users.map((u) => u._id), usernames: users.map((u) => u.username) };
  cachedAt = Date.now();
  return cached;
};

// Test account ids to leave out for this viewer: none when the viewer is a test account
const hiddenTestAccountIds = async (viewer) => {
  if (viewer && viewer.isTestAccount) return [];
  return (await getTestAccounts()).ids;
};

module.exports = { getTestAccounts, hiddenTestAccountIds };
