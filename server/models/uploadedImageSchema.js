const mongoose = require("mongoose");

// Records who uploaded a post image (claimed right after upload), so only the
// uploader can delete it from Cloudinary.
const uploadedImageSchema = new mongoose.Schema({
  publicId: { type: String, required: true, unique: true },
  url: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("UploadedImage", uploadedImageSchema);
