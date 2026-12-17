const mongoose = require("mongoose");

// A social account that came back from LinkedIn/Facebook but is not saved yet.
// It is only saved when the same logged-in user confirms it (see /auth/:provider/finalize),
// so a connect link made by someone else can't attach your account to theirs.
const pendingSocialConnectSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  provider: { type: String, required: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  createdAt: { type: Date, default: Date.now, expires: 600 } // removed after 10 minutes
});

module.exports = mongoose.model("PendingSocialConnect", pendingSocialConnectSchema);
