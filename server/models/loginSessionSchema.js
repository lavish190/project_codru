const mongoose = require("mongoose");

// One record per sign-in: this person, on this browser. Its _id is the "sid" in the login
// token, so ending the record signs that device out at once (utils/sessions.js).
const loginSessionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  deviceId: { type: String, default: "" }, // random id the browser keeps for itself (X-Device header)
  device: { type: String, default: "" }, // "Chrome on Windows"
  kind: { type: String, enum: ["computer", "phone", "tablet"], default: "computer" },
  method: { type: String, default: "" }, // password, code, google, signup; "" = signed in before this list existed
  createdAt: { type: Date, default: Date.now },
  lastActiveAt: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
  pushEndpoint: { type: String, default: "" }, // this browser's push address, dropped when it's signed out
  notMeAt: { type: Date, default: null }, // "This wasn't me" was pressed in the alert email
});

// MongoDB removes the record by itself once its token has expired
loginSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.LoginSession || mongoose.model("LoginSession", loginSessionSchema);
