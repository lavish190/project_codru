const mongoose = require("mongoose");

// Short-lived named lock (unique key). Used where two requests at once must not both
// create the same record, e.g. one CRM lead per phone number (FU6). Deleted after
// use; the TTL cleans up after a crash.
const keyLockSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: Date.now, expires: 60 },
});

module.exports = mongoose.models.KeyLock || mongoose.model("KeyLock", keyLockSchema);
