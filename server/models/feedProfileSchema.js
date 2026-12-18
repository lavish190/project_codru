const mongoose = require("mongoose");

// One per user: what the smart feed has learned about their taste.
// Scores fade over time (see utils/feedEngine.js), so old actions matter less.
const affinitySchema = new mongoose.Schema(
  {
    key: { type: String, required: true }, // author id or hashtag
    score: { type: Number, default: 0 },
    updatedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const feedProfileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    taste: { type: [Number], default: undefined }, // blend of the fingerprints of posts they engaged with
    tasteWeight: { type: Number, default: 0 },
    tasteModel: { type: String, default: null },
    tasteUpdatedAt: { type: Date, default: null },
    authorAffinity: { type: [affinitySchema], default: [] },
    hashtagAffinity: { type: [affinitySchema], default: [] },
    lastFeedLoadAt: { type: Date, default: null }
  },
  { timestamps: true }
);

module.exports = mongoose.model("FeedProfile", feedProfileSchema);
