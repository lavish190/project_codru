// One-time backfill: add every saved website contact form message (Enquiry) to the CRM.
//   node scripts/syncEnquiriesToCrm.js --dry-run   (report only)
//   node scripts/syncEnquiriesToCrm.js             (write changes)
// New messages are added automatically since app PR 50. Old messages only add a note and
// the "website" source: they don't reopen Lost leads or change any lead's status.
require("dotenv").config();
const mongoose = require("mongoose");
require("../db/conn");

const Enquiry = require("../models/enquirySchema");
const Lead = require("../models/Lead");
const { normalizePhone, phoneVariants } = require("../utils/phone");
const { linkEnquiryToCrm } = require("../utils/leadSync");

const DRY_RUN = process.argv.includes("--dry-run");

const run = async () => {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }

  // Oldest first, so each lead's notes end up newest on top
  const enquiries = await Enquiry.find({ crmLeadId: null }).sort({ createdAt: 1 });
  console.log(`Found ${enquiries.length} contact messages not in the CRM yet. ${DRY_RUN ? "(dry run)" : ""}`);

  let linked = 0, created = 0, skipped = 0;
  for (const enquiry of enquiries) {
    const phone = normalizePhone(enquiry.countryCode ? `${enquiry.countryCode}${enquiry.phone}` : enquiry.phone);
    const day = enquiry.createdAt ? enquiry.createdAt.toISOString().slice(0, 10) : "no date";
    if (!phone) {
      console.log(`${day} | ${enquiry.name} | no usable phone, skipped`);
      skipped++;
      continue;
    }
    if (DRY_RUN) {
      const exists = await Lead.exists({ phoneNumber: { $in: phoneVariants(phone) } });
      console.log(`${day} | ${enquiry.name} | ${phone} → ${exists ? "existing CRM lead" : "new CRM lead"}`);
      exists ? linked++ : created++;
      continue;
    }
    const result = await linkEnquiryToCrm(enquiry, { reopen: false });
    if (!result) skipped++;
    else result.created ? created++ : linked++;
  }

  console.log(`Done. Added to existing CRM leads: ${linked}. New CRM leads: ${created}. Skipped: ${skipped}.`);
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
