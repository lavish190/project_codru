const mongoose = require("mongoose");

// A class recording whose Google Drive link is open right now (utils/recordingLinks.js).
// The row is saved before the link is opened, so a crash can never leave a link open for good.
const openRecordingSchema = new mongoose.Schema({
  fileId: { type: String, required: true, unique: true },
  closesAt: { type: Date, required: true, index: true },
}, { timestamps: true });

module.exports = mongoose.model("OPENRECORDING", openRecordingSchema);
