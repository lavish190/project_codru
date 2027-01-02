const mongoose = require("mongoose");

const CODE_MINUTES = 15;

// 🚨 The Temporary Waiting Room for OTPs
const otpSchema = new mongoose.Schema({
  email: { type: String, required: true }, // whose code it is; not always an address (utils/otp.js keys)
  sentTo: { type: String }, // the address, when `email` is not one
  otp: { type: String, required: true },
  attempts: { type: Number, default: 0 }, // wrong tries; the code is deleted after MAX_OTP_ATTEMPTS
  undelivered: { type: Boolean, default: false }, // the mail came back: the address doesn't work
  createdAt: { type: Date, default: Date.now }
}, { autoIndex: false });

// Codes delete themselves
otpSchema.index({ createdAt: 1 }, { expireAfterSeconds: CODE_MINUTES * 60 });

// Create the model (avoids overwriting if it already exists)
const OTP = mongoose.model("OTP", otpSchema);

// MongoDB doesn't change the time of an index it already has (it was 5 minutes until
// Jan 2027), so that is done here instead of by autoIndex.
const setExpiry = async () => {
  const seconds = CODE_MINUTES * 60;
  try {
    const indexes = await OTP.collection.indexes().catch(() => []); // no collection yet: none
    const index = indexes.find((i) => i.key.createdAt);
    if (!index) return await OTP.createIndexes();
    if (index.expireAfterSeconds === seconds) return;
    await mongoose.connection.db.command({ collMod: OTP.collection.name, index: { keyPattern: { createdAt: 1 }, expireAfterSeconds: seconds } });
    console.log(`Email codes now last ${CODE_MINUTES} minutes`);
  } catch (error) {
    console.error("OTP index error:", error.message);
  }
};
if (mongoose.connection.readyState === 1) setExpiry();
else mongoose.connection.once("open", setExpiry);

module.exports = OTP;
module.exports.CODE_MINUTES = CODE_MINUTES;
