const mongoose = require("mongoose");

// Log of likes, comments, saves and shares. Taste is built from it, so it can be rebuilt
// if the model or the weights change. active=false means it was undone (unlike, unsave).
const postInteractionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true },
  type: { type: String, enum: ["like", "comment", "save", "share"], required: true },
  active: { type: Boolean, default: true },
  at: { type: Date, default: Date.now }
});

postInteractionSchema.index({ userId: 1, at: -1 });
postInteractionSchema.index({ postId: 1, type: 1 });
postInteractionSchema.index({ userId: 1, postId: 1, type: 1, at: -1 });

module.exports = mongoose.model("PostInteraction", postInteractionSchema);
