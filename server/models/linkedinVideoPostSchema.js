const mongoose = require('mongoose');

// One class clip planned for the CuTe LinkedIn page. Rows come from schedule.csv in the
// Google Drive folder (utils/linkedinPageVideos.js); the server posts each one at its time.
const linkedinVideoPostSchema = new mongoose.Schema({
  fileName: { type: String, required: true },      // as written in schedule.csv
  driveFileId: String,                             // filled in when the file is found in the folder
  captionsFileId: String,                          // same-name .srt in the folder, uploaded as captions
  folderId: { type: String, required: true },
  caption: { type: String, default: '' },
  title: { type: String, default: '' },            // shown under the video on LinkedIn (optional)
  scheduledAt: { type: Date, required: true },     // UTC
  status: {
    type: String,
    enum: ['scheduled', 'posting', 'posted', 'failed', 'removed'],
    default: 'scheduled'
  },
  postingStartedAt: Date,
  attempts: { type: Number, default: 0 },
  videoUrn: String,
  postUrn: String,
  postedAt: Date,
  error: String
}, { timestamps: true });

linkedinVideoPostSchema.index({ folderId: 1, fileName: 1 }, { unique: true });
linkedinVideoPostSchema.index({ status: 1, scheduledAt: 1 });

module.exports = mongoose.model('LinkedInVideoPost', linkedinVideoPostSchema);
