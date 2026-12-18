const mongoose = require("mongoose");

// A post a user actually looked at (at least half the card on screen for 1.5 seconds).
const postSeenSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true },
  firstSeenAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  commentCountAtSeen: { type: Number, default: 0 }
});

postSeenSchema.index({ userId: 1, postId: 1 }, { unique: true });
postSeenSchema.index({ userId: 1, lastSeenAt: -1 });

module.exports = mongoose.model("PostSeen", postSeenSchema);
