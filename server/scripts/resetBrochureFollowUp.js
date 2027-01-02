// Testing helper: reset brochure views and WhatsApp follow-up state for one phone number,
// so the next brochure open starts the sequence again from scratch.
//   node scripts/resetBrochureFollowUp.js 917300199100
// Only touches PlanLead (brochure request) records for that number; the CRM lead is left as is.
require("dotenv").config();
const mongoose = require("mongoose");
require("../db/conn");

const PlanLead = require("../models/planLeadSchema");
const Lead = require("../models/Lead");
const { phoneVariants } = require("../utils/phone");

const run = async () => {
  const phone = process.argv[2];
  if (!phone) {
    console.log("Usage: node scripts/resetBrochureFollowUp.js <phone number>");
    process.exit(1);
  }
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }

  const variants = phoneVariants(phone);
  const filter = { $or: [{ whatsapp: { $in: variants } }, { phone: { $in: variants } }] };
  const res = await PlanLead.updateMany(filter, {
    $set: {
      viewCount: 0,
      firstViewedAt: null,
      lastViewedAt: null,
      followUp: { stage: 0, optedOut: false, stoppedReason: null, messages: [] }
    }
  });
  console.log(`Reset ${res.modifiedCount} brochure request(s) for ${variants[0]}.`);

  const lead = await Lead.findOne({ phoneNumber: { $in: variants } }).lean();
  if (lead) {
    console.log(`CRM lead status is "${lead.status}".` +
      (Lead.OPEN_STAGES.includes(lead.status) ? "" : " Follow-ups only send while it is New, Contacted or Follow-up, so move it back on the CRM board to test."));
  }
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error("Reset failed:", err);
  process.exit(1);
});
