const mongoose = require("mongoose");

// 1. Upgraded Reply Schema
const ReplySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    text: { type: String, required: true },
    editedAt: { type: Date }, // last time the author changed the text
    likedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    dislikedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], 
    replies: [this], 
  },
  { timestamps: true }
);

// 2. Upgraded Comment Schema
const CommentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    text: { type: String, required: true },
    editedAt: { type: Date }, // last time the author changed the text
    likedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    dislikedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    replies: [ReplySchema], 
  },
  { timestamps: true }
);

// 🚨 NEW: Distribution Sub-Schema for multi-platform tracking
const DistributionSchema = new mongoose.Schema(
  {
    cute: {
      status: { type: String, enum: ['unselected', 'posted', 'scheduled', 'failed'], default: 'posted' },
      scheduledFor: { type: Date, default: null },
      publishedAt: { type: Date, default: null }
    },
    linkedin: {
      status: { type: String, enum: ['unselected', 'posted', 'scheduled', 'failed'], default: 'unselected' },
      scheduledFor: { type: Date, default: null },
      publishedAt: { type: Date, default: null },
      errorLog: { type: String, default: null }, // Helpful for debugging expired tokens
      postUrn: { type: String, default: null } // LinkedIn's id for our copy (used to delete it)
    },
    facebook: {
      status: { type: String, enum: ['unselected', 'posted', 'scheduled', 'failed'], default: 'unselected' },
      scheduledFor: { type: Date, default: null },
      publishedAt: { type: Date, default: null },
      errorLog: { type: String, default: null },
      postId: { type: String, default: null }, // Facebook's id for our copy (used to edit or delete it)
      pageId: { type: String, default: null }  // the Page it went to
    }
  },
  { _id: false } // Prevents Mongoose from creating a redundant ID for this sub-object
);

// 3. Upgraded Post Schema
const postSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  
  images: { type: [String], default: [] },
  title: { type: String }, 
  content: { type: String, default: "" }, // may be empty for an image-only post (the routes check text or images) 
  slug: { type: String, unique: true, sparse: true },

  // LEGACY FIELDS: Kept here so existing database posts don't break
  status: { type: String, enum: ["published", "scheduled"], default: "published" },
  scheduledFor: { type: Date, default: null },
  
  // 🚨 NEW: Multi-platform distribution tracking
  distribution: {
    type: DistributionSchema,
    default: () => ({}) // This ensures Mongoose generates the default structure even for old posts!
  },
  
  createdAt: {
    type: Date,
    default: Date.now,
  },
  comments: [CommentSchema], 
  
  likes: { type: Number, default: 0 },
  dislikes: { type: Number, default: 0 },
  likedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], 
  dislikedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], 

  // --- Smart feed ---
  // Meaning fingerprint of the post text (see utils/embeddings.js). Hidden from normal queries.
  embedding: { type: [Number], default: undefined, select: false },
  embeddingModel: { type: String, default: null }, // which model made it, so a model change can redo them
  hashtags: { type: [String], default: [], index: true }, // lowercased tags the author wrote
  commentCount: { type: Number, default: 0 }, // comments + replies, kept in step on add/delete
  lastActivityAt: { type: Date, default: null } // last comment time (revisit "new replies")
});

postSchema.index({ status: 1, createdAt: -1 });
postSchema.index({ userId: 1, createdAt: -1 });

const Post = mongoose.model("Post", postSchema);
module.exports = Post;