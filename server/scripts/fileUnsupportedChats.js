// One-time clean-up: move WhatsApp chats that only ever sent "unsupported" messages
// (usually other businesses' marketing) into the "Other" folder and hide their CRM leads.
//   node scripts/fileUnsupportedChats.js --dry-run   (report only)
//   node scripts/fileUnsupportedChats.js             (write changes)
// A chat is skipped if it has any real incoming message, any message from the team,
// or a lead the team already moved past "New" or worked on (website request, notes, staff).
require("dotenv").config();
const mongoose = require("mongoose");
require("../db/conn");

const Contact = require("../models/Contact");
const Lead = require("../models/Lead");
const Message = require("../models/Message");
const { phoneVariants } = require("../utils/phone");

const DRY_RUN = process.argv.includes("--dry-run");
const isJunk = (m) => m.messageType === "unsupported" || /^\[Unsupported message type: unsupported\]$/.test(m.messageBody || "");

const run = async () => {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }
  const contacts = await Contact.find({ isOther: { $ne: true } }).lean();
  let moved = 0;
  for (const c of contacts) {
    const nums = [String(c.phoneNumber), ...phoneVariants(c.phoneNumber)];
    const msgs = await Message.find({ userNumber: { $in: nums } }).select("direction messageType messageBody").lean();
    if (msgs.length === 0) continue;
    if (msgs.some((m) => m.direction !== "incoming" || !isJunk(m))) continue;

    const leads = await Lead.find({ phoneNumber: { $in: phoneVariants(c.phoneNumber) } }).lean();
    const worked = leads.some((l) => l.status !== "New" || (l.sources || []).includes("website") || l.notes || (l.assignedTo || []).length);
    if (worked) continue;

    moved++;
    console.log(`${DRY_RUN ? "Would move" : "Moving"} ${c.name || "?"} (+${c.phoneNumber}) - ${msgs.length} unsupported message(s), ${leads.length} lead(s)`);
    if (DRY_RUN) continue;
    await Contact.updateOne({ _id: c._id }, {
      $set: { isOther: true, otherReason: "auto", ...(/^\[Unsupported message type/.test(c.lastMessage || "") ? { lastMessage: "[Message WhatsApp can't show here]" } : {}) }
    });
    await Lead.updateMany({ phoneNumber: { $in: phoneVariants(c.phoneNumber) } }, { $set: { hidden: true } });
    await Message.updateMany({ userNumber: { $in: nums }, messageType: "unsupported" }, { $set: { messageBody: "[Message WhatsApp can't show here]" } });
  }
  console.log(`${DRY_RUN ? "Would move" : "Moved"} ${moved} chat(s) to Other.`);
  await mongoose.disconnect();
};

run().catch((e) => { console.error(e); process.exit(1); });
