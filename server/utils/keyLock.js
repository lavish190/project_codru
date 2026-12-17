const KeyLock = require("../models/keyLockSchema");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs fn() while holding the named lock. If another request holds it, waits for it
 * (up to waitMs) and then runs fn() anyway, so a stuck lock never blocks the work;
 * fn() should look again for what the other request may have created.
 */
const withKeyLock = async (key, fn, { waitMs = 5000, stepMs = 100 } = {}) => {
  const started = Date.now();
  let held = false;
  while (!held) {
    try {
      await KeyLock.create({ key });
      held = true;
    } catch (err) {
      if (!err || err.code !== 11000) throw err;
      if (Date.now() - started >= waitMs) break;
      await sleep(stepMs);
    }
  }
  try {
    return await fn();
  } finally {
    if (held) await KeyLock.deleteOne({ key }).catch(() => {});
  }
};

module.exports = { withKeyLock };
