const mongoose = require("mongoose");

// Failed sign-in counter per account and per IP (U10). Each record lives 15 minutes
// from the first failure, so a lockout lifts by itself.
const loginAttemptSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now, expires: 15 * 60 },
});

module.exports = mongoose.models.LoginAttempt || mongoose.model("LoginAttempt", loginAttemptSchema);
