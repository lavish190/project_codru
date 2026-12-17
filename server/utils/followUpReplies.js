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

// The same button tap within this window doesn't send the reply or alert again
const REPEAT_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

// Exact phrases (after cleaning) that count even when typed as a normal message
const INTENTS = {
  book: ["book free call", "book a free call", "yes book a call", "book a call", "मुफ़्त कॉल बुक करें", "मुफ्त कॉल बुक करें"],
  question: ["ask a question", "सवाल पूछें"],
  optout: ["not now", "अभी नहीं", "stop", "unsubscribe"]
};

// Keywords used only for template button taps, where the parent can't type freely.
// Checked in this order, so "Not now" never counts as a booking.
const BUTTON_KEYWORDS = [
  ["optout", ["not now", "no thanks", "later", "stop", "unsubscribe", "अभी नहीं", "नहीं"]],
  ["book", ["book", "call", "schedule", "बुक", "कॉल"]],
  ["question", ["question", "ask", "query", "सवाल", "पूछ"]]
];

// Lowercase, drop punctuation and emoji, collapse spaces ("Book a free call." → "book a free call")
const cleanText = (text) =>
  String(text || "")
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

// The app's discovery-call booking page (live counsellor slots, like Calendly)
const BOOKING_URL = `${(process.env.FRONTEND_URL || "https://app.curiousteamlearning.com").replace(/\/$/, "")}/homeschool-application`;

const AUTO_REPLIES = {
  book: `Wonderful! 😊 Pick a time that suits you for your free counselling call here:\n${BOOKING_URL}\n\nIt takes less than a minute, and you'll get a Google Meet link right away. If none of the times work, just reply here and we'll find one.`,
  question: "Of course! Please type your question here and our counsellor will reply shortly.",
  optout: "No problem at all. Your brochure link stays open for you, and you can message us here anytime."
};

const CRM_TEXT = {
  book: "Wants a free counselling call",
  question: "Has a question",
  optout: "Opted out (Not now)",
  replied: "Parent replied on WhatsApp"
};

const detectIntent = (text, msgType = "text") => {
  const clean = cleanText(text);
  if (!clean) return null;

  for (const [intent, phrases] of Object.entries(INTENTS)) {
    if (phrases.some((p) => cleanText(p) === clean)) return intent;
  }

  // A tap on a template button: match on keywords so small wording differences still work
  if (msgType === "button" || msgType === "interactive") {
    for (const [intent, keywords] of BUTTON_KEYWORDS) {
      if (keywords.some((k) => clean.includes(cleanText(k)))) return intent;
    }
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

  const intent = detectIntent(text, msgType);
  const now = new Date();
  const ids = planLeads.map((p) => p._id);

  // 1. Any reply ends an automated sequence that is under way
  const set = { "followUp.stoppedReason": intent === "optout" ? "opted_out" : "replied" };
  if (intent === "optout") set["followUp.optedOut"] = true;
  // Only sequences that have started (brochure opened); a chat before that doesn't block a future follow-up
  await PlanLead.updateMany(
    { _id: { $in: ids }, firstViewedAt: { $ne: null }, "followUp.stoppedReason": null },
    { $set: set }
  );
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

  // Repeat "Book a free call" / "Ask a question" taps within a day get no second reply
  // and no second team alert (FU3). The claim is atomic, so two quick taps send one.
  if (intent === "book" || intent === "question") {
    const field = intent === "book" ? "followUp.lastBookReplyAt" : "followUp.lastQuestionReplyAt";
    const dayAgo = new Date(now.getTime() - REPEAT_REPLY_WINDOW_MS);
    const claimed = await PlanLead.updateMany(
      { _id: { $in: ids }, $or: [{ [field]: null }, { [field]: { $lte: dayAgo } }] },
      { $set: { [field]: now } }
    );
    if (claimed.modifiedCount === 0) return { intent, at: now, repeated: true };
  }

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
      ? `📞 ${name} wants a free counselling call (${plans}). They've been sent the booking link; follow up on WhatsApp if they don't book.`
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

module.exports = { handleFollowUpReply, detectIntent, BOOKING_URL };
