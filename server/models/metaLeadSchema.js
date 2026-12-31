const mongoose = require("mongoose");

// One answered form from a Facebook or Instagram ad. Meta deletes its own copy after
// 90 days, so the answers are kept here as well as in the CRM lead's notes.
const metaLeadSchema = new mongoose.Schema({
  leadgenId: { type: String, required: true, unique: true }, // Meta's id, so nothing is added twice
  formId: String,
  formName: { type: String, default: "" },
  adName: { type: String, default: "" },
  campaignName: { type: String, default: "" },
  platform: { type: String, enum: ["facebook", "instagram"], default: "facebook" },
  name: { type: String, default: "" },
  phone: { type: String, default: "" }, // digits with country code (utils/phone.js)
  email: { type: String, default: "" },
  answers: [{ _id: false, question: String, answer: String }], // every other question on the form
  submittedAt: { type: Date, required: true },

  crmLeadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
  notifiedAt: { type: Date, default: null },
  emailedAt: { type: Date, default: null },
  emailAttempts: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model("MetaLead", metaLeadSchema);
