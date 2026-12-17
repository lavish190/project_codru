// Admin audit log (U13). Users' own notifications are cleared after 7 days to keep
// their bell short; a copy of every notification event is kept here for 1 year.
const mongoose = require("mongoose");

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

const auditLogSchema = new mongoose.Schema({
  recipient: { type: String, default: "" },          // username (or "All users" for a broadcast)
  recipientId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  triggeredBy: { type: String, default: "System" },
  action: { type: String, default: "" },
  link: { type: String, default: "" },
  date: { type: Date, default: Date.now },
});

auditLogSchema.index({ date: -1 });
auditLogSchema.index({ date: 1 }, { expireAfterSeconds: ONE_YEAR_SECONDS });

module.exports = mongoose.models.AuditLog || mongoose.model("AuditLog", auditLogSchema);
