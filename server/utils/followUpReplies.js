// ==========================================
// BROCHURE FOLLOW-UP: INCOMING REPLIES
// Called from the WhatsApp webhook for every incoming message.
// Any reply stops the automated sequence (a human takes over); the template
// quick-reply buttons also get an instant answer and update the CRM.
// ==========================================
const PlanLead = require("../models/planLeadSchema");
const Lead = require("../models/Lead");
const User = require("../models/userSchema");
const sendAutoNotification = require("./notify");
const { sendWhatsAppText } = require("./whatsappSender");
const { phoneVariants } = require("./phone");

const INTENTS = {
  book: ["book free call", "yes, book a call", "book a call", "मुफ़्त कॉल बुक करें", "मुफ्त कॉल बुक करें"],
  question: ["ask a question", "सवाल पूछें"],
  optout: ["not now", "अभी नहीं", "stop", "unsubscribe"]
};

const AUTO_REPLIES = {
  book: "Wonderful! 😊 Our counsellor will message you here shortly with a few open time slots. Reply with the one that suits you.",
  question: "Of course! Please type your question here and our counsellor will reply shortly.",
  optout: "No problem at all. Your brochure link stays open for you, and you can message us here anytime."
};

const CRM_TEXT = {
  book: "Wants a free counselling call",
  question: "Has a question",
  optout: "Opted out (Not now)",
  replied: "Parent replied on WhatsApp"
};

const detectIntent = (text) => {
  const clean = String(text || "").trim().toLowerCase();
  for (const [intent, phrases] of Object.entries(INTENTS)) {
    if (phrases.includes(clean)) return intent;
  }
  return null;
};

const handleFollowUpReply = async (app, fromNumber, text, msgType) => {
  const variants = phoneVariants(fromNumber);
  if (variants.length === 0) return;

  const planLeads = await PlanLead.find({
    $or: [{ whatsapp: { $in: variants } }, { phone: { $in: variants } }]
  });
  if (planLeads.length === 0) return;

  const intent = detectIntent(text);
  const now = new Date();
  const ids = planLeads.map((p) => p._id);

  // 1. Any reply ends the automated sequence
  const set = { "followUp.stoppedReason": intent === "optout" ? "opted_out" : "replied" };
  if (intent === "optout") set["followUp.optedOut"] = true;
  await PlanLead.updateMany({ _id: { $in: ids }, "followUp.stoppedReason": null }, { $set: set });
  if (intent === "optout") {
    await PlanLead.updateMany({ _id: { $in: ids } }, { $set: { "followUp.optedOut": true } });
  }

  // 2. Update the CRM lead
  const crmLead = await Lead.findOne({ phoneNumber: { $in: variants } }).sort({ createdAt: 1 });
  if (crmLead) {
    const crmSet = { followUpStatus: CRM_TEXT[intent || "replied"] };
    if (["book", "question"].includes(intent) && crmLead.status === "New") crmSet.status = "Contacted";
    if (intent === "optout" && ["New", "Contacted"].includes(crmLead.status)) crmSet.status = "Lost";
    await Lead.updateOne({ _id: crmLead._id }, { $set: crmSet });
  }

  if (!intent) return;

  // 3. Instant answer (free-form is allowed: the parent just opened the 24-hour window)
  try {
    await sendWhatsAppText({ app, to: fromNumber, body: AUTO_REPLIES[intent] });
  } catch (err) {
    console.error("[FollowUp] Auto-reply failed:", err.response?.data || err.message);
  }

  // 4. Tell the team when a parent wants a call or has a question
  if (intent === "book" || intent === "question") {
    const name = crmLead?.name || planLeads[0].name;
    const plans = [...new Set(planLeads.map((p) => p.plan_interest))].join(", ");
    const message = intent === "book"
      ? `📞 ${name} wants a free counselling call (${plans}). Send them slots on WhatsApp.`
      : `❓ ${name} has a question about ${plans}. Reply on WhatsApp.`;
    try {
      const admins = await User.find({ isAdmin: true }).select("_id");
      await Promise.all(admins.map((a) => sendAutoNotification(app, a._id, message, "whatsapp-crm", "Sales Bot")));
    } catch (err) {
      console.error("[FollowUp] Notification failed:", err.message);
    }
  }
  return { intent, at: now };
};

module.exports = { handleFollowUpReply, detectIntent };
