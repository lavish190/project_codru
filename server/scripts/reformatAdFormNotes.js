// One-time update: the first Facebook and Instagram leads were saved with each question and
// answer on one line. This saves them in the newer layout, with the answer on its own line.
//   node scripts/reformatAdFormNotes.js --dry-run   (report only)
//   node scripts/reformatAdFormNotes.js             (write changes)
// Only the form's own text changes. Anything the team added to the notes stays, and running
// it again changes nothing.
require("dotenv").config();
const mongoose = require("mongoose");
require("../db/conn");

const Lead = require("../models/Lead");
const MetaLead = require("../models/metaLeadSchema");
const { adFormNote } = require("../utils/leadSync");

const DRY_RUN = process.argv.includes("--dry-run");

// Exactly how the note was written before app PR 68
const oldNote = (metaLead) => [
  adFormNote(metaLead).split("\n")[0],
  ...metaLead.answers.map((a) => `${a.question.replace(/[:\s]+$/, "")}${/\?\s*$/.test(a.question) ? "" : ":"} ${a.answer}`),
].join("\n");

const run = async () => {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }

  const metaLeads = await MetaLead.find({ crmLeadId: { $ne: null }, "answers.0": { $exists: true } }).sort({ submittedAt: 1 });
  console.log(`Found ${metaLeads.length} ad forms in the CRM. ${DRY_RUN ? "(dry run, nothing is saved)" : ""}`);

  const count = { updated: 0, "already in the new layout": 0, "edited by hand, left as it is": 0, "lead deleted": 0 };
  for (const metaLead of metaLeads) {
    const lead = await Lead.findById(metaLead.crmLeadId).select("description").lean();
    const before = lead?.description || "";
    let result = "updated";
    if (!lead) result = "lead deleted";
    else if (before.includes(adFormNote(metaLead))) result = "already in the new layout";
    else if (!before.includes(oldNote(metaLead))) result = "edited by hand, left as it is";
    else if (!DRY_RUN) {
      // Matching the text we read keeps an edit someone saves at the same moment
      const saved = await Lead.updateOne(
        { _id: lead._id, description: before },
        { $set: { description: before.replace(oldNote(metaLead), () => adFormNote(metaLead)) } }
      );
      if (!saved.modifiedCount) result = "edited by hand, left as it is";
    }
    count[result]++;
    console.log(`${metaLead.submittedAt.toISOString().slice(0, 10)} | ${metaLead.name || "no name"} | ${DRY_RUN && result === "updated" ? "will be updated" : result}`);
  }

  console.log("Done.", Object.entries(count).map(([what, n]) => `${what}: ${n}`).join(", "));
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error("Update failed:", err);
  process.exit(1);
});
