const mongoose = require("mongoose");

const enquirySchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true, // Removes extra spaces
  },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true, // Converts email to lowercase
    match: [/.+@.+\..+/, "Please enter a valid email address"], // Email validation
  },
  // Older enquiries only: new ones keep the country code inside `phone`
  countryCode: {
    type: String,
    match: [/^\+\d{1,4}$/, "Please enter a valid country code"], // e.g. +91, +1
  },
  // Digits with country code, e.g. "917300199100" (any country, so NRI numbers fit too)
  phone: {
    type: String,
    required: true,
    match: [/^\d{8,15}$/, "Please enter a valid phone number"],
  },
  city: {
    type: String,
    trim: true,
  },
  message: {
    type: String,
    required: true,
    trim: true,
  },
  createdAt: {
    type: Date,
    default: Date.now, // Automatically sets the current date and time
  },
  // The CRM lead this message was added to (utils/leadSync.js linkEnquiryToCrm)
  crmLeadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
});


const Enquiry = mongoose.model("Enquiry", enquirySchema);

module.exports = Enquiry;