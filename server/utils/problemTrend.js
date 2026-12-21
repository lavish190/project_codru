// Trending score for a problem: recent views and "This is us too" taps, fading by half every
// 7 days. A tap counts like 5 views (it says much more than a visit).
const HALF_LIFE_DAYS = 7;
const ME_TOO_WEIGHT = 5;
const KEEP_DAYS = 60;

const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);

const trendScore = (daily = [], now = new Date()) => {
  const today = Date.parse(dayKey(now));
  return daily.reduce((sum, d) => {
    const age = Math.max(0, (today - Date.parse(d.day)) / 86400000);
    return sum + ((d.views || 0) + ME_TOO_WEIGHT * (d.meToo || 0)) * Math.pow(0.5, age / HALF_LIFE_DAYS);
  }, 0);
};

// Pinned first, then trend, then newest.
const byTrend = (a, b) =>
  (b.pinned === true) - (a.pinned === true) ||
  b.trend - a.trend ||
  new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0);

const oldestKeptDay = (now = new Date()) => dayKey(new Date(now.getTime() - KEEP_DAYS * 86400000));

module.exports = { trendScore, byTrend, dayKey, oldestKeptDay, HALF_LIFE_DAYS, ME_TOO_WEIGHT };
