const mongoose = require("mongoose");

// Remembers that a visitor already counted for a problem today, so refreshes and repeat
// taps don't push it up "Trending". Only a hash is kept (no IP), and it expires after 2 days.
const problemHitSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 48 },
});

module.exports = mongoose.models.ProblemHit || mongoose.model("ProblemHit", problemHitSchema);
