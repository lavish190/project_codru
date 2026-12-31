const mongoose = require("mongoose");

// The details and fees PDF the team uploaded from the Management page (one record).
// Kept here because files saved on the server are lost with every deploy.
const leadPdfSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  data: { type: Buffer, required: true },
  uploadedBy: { type: String, default: "" },
}, { timestamps: true });

module.exports = mongoose.model("LeadPdf", leadPdfSchema);
