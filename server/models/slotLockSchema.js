const mongoose = require("mongoose");

// Short-lived lock held while one booking for a counselor's slot is being created (AD10).
// The unique index means two parents clicking the same slot at the same moment can't
// both get it. Locks are deleted right after use; the TTL cleans up after a crash.
const slotLockSchema = new mongoose.Schema({
  counselor: { type: mongoose.Schema.Types.ObjectId, required: true },
  date: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now, expires: 120 },
});

slotLockSchema.index({ counselor: 1, date: 1 }, { unique: true });

module.exports = mongoose.models.SlotLock || mongoose.model("SlotLock", slotLockSchema);
