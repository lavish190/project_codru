const mongoose = require("mongoose");

// One public video from the company YouTube channel, copied here by utils/youtubeSync.js
// so the website can build its "Real classes" gallery from it (like blogs).
const classVideoSchema = new mongoose.Schema({
  youtubeId: { type: String, required: true, unique: true },
  slug: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  description: { type: String, default: "" },
  subject: { type: String, default: "" },
  durationSec: { type: Number, default: 0 },
  publishedAt: { type: Date },
  // Hidden from the site: a Short (in the "Shorts" playlist), or no longer public on YouTube.
  hidden: { type: Boolean, default: false },
  lastSeenAt: { type: Date },
}, { timestamps: true });

module.exports = mongoose.models.ClassVideo || mongoose.model("ClassVideo", classVideoSchema);
