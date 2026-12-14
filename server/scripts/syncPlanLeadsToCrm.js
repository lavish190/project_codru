// One-time backfill: link every existing website brochure request (PlanLead) to a CRM lead.
//   node scripts/syncPlanLeadsToCrm.js --dry-run   (report only)
//   node scripts/syncPlanLeadsToCrm.js             (write changes)
// Brochure view counts from before this change were never saved, so they start at 0.
require("dotenv").config();
const mongoose = require("mongoose");
require("../db/conn");

const PlanLead = require("../models/planLeadSchema");
const Lead = require("../models/Lead");
const { normalizePhone } = require("../utils/phone");
const { linkPlanLeadToCrm } = require("../utils/leadSync");

const DRY_RUN = process.argv.includes("--dry-run");

const run = async () => {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }

  const planLeads = await PlanLead.find().sort({ createdAt: 1 });
  console.log(`Found ${planLeads.length} brochure requests. ${DRY_RUN ? "(dry run)" : ""}`);

  let linked = 0, created = 0;
  for (const planLead of planLeads) {
    const phone = normalizePhone(planLead.phone) || planLead.phone;
    const whatsapp = normalizePhone(planLead.whatsapp || planLead.phone) || planLead.whatsapp;

    if (DRY_RUN) {
      const exists = await Lead.exists({ phoneNumber: { $in: [whatsapp, whatsapp.slice(-10), phone, phone.slice(-10)] } });
      console.log(`${planLead.name} | ${planLead.plan_interest} | ${whatsapp} → ${exists ? "existing CRM lead" : "new CRM lead"}`);
      exists ? linked++ : created++;
      continue;
    }

    await PlanLead.updateOne({ _id: planLead._id }, { $set: { phone, whatsapp } });
    planLead.phone = phone;
    planLead.whatsapp = whatsapp;

    const before = await Lead.countDocuments();
    await linkPlanLeadToCrm(planLead);
    (await Lead.countDocuments()) > before ? created++ : linked++;
  }

  console.log(`Done. Linked to existing CRM leads: ${linked}. New CRM leads: ${created}.`);
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
