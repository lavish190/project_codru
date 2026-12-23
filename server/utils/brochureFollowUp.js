// ==========================================
// BROCHURE FOLLOW-UP JOB
// After a parent first opens their brochure link:
//   T + 1h   → "brochure_followup_call" (free counselling call offer)
//   T + 22h  → "brochure_reminder_call" if they haven't replied
//   or, if they opened the brochure again after message 1 → "brochure_repeat_view" instead
// Max 2 messages per brochure request. Stops on any reply, "Not now", or when the
// CRM lead moves past "Contacted". Only sends 10:00 AM – 8:30 PM IST.
//
// Env:
//   BROCHURE_FOLLOWUP_ENABLED=true        master switch (off by default)
//   BROCHURE_FOLLOWUP_MAX_PER_DAY=50      daily cap on automated sends
//   BROCHURE_FOLLOWUP_TEST_NUMBERS=91...  comma list; when set, ONLY these numbers get messages
//   BROCHURE_FOLLOWUP_LANG=en|hi          which first-message template to use (default en)
//   BROCHURE_FOLLOWUP_TEMPLATE_LANG_CODE   Meta language code the templates are registered under (default en)
// ==========================================
const PlanLead = require("../models/planLeadSchema");
const Lead = require("../models/Lead");
const Message = require("../models/Message");
const { sendWhatsAppTemplate } = require("./whatsappSender");
const { normalizePhone, phoneVariants } = require("./phone");
const { linkPlanLeadToCrm } = require("./leadSync");

const HOUR = 60 * 60 * 1000;

const TEMPLATES = {
  first: { en: "brochure_followup_call", hi: "brochure_followup_call_hi" },
  reminder: { en: "brochure_reminder_call" },
  repeat_view: { en: "brochure_repeat_view" }
};

const TIMING = {
  firstAfter: 1 * HOUR,           // after first view
  reminderAfterView: 22 * HOUR,   // after first view
  reminderAfterFirstMsg: 6 * HOUR, // never two messages closer than this
  repeatViewAfterFirstMsg: 3 * HOUR,
  giveUpAfter: 36 * HOUR          // after first view (quiet hours can push sends late)
};

const IST_OFFSET_MIN = 330;
const SEND_START_MIN = 10 * 60;       // 10:00 IST
const SEND_END_MIN = 20 * 60 + 30;    // 20:30 IST
const MAX_SEND_ERRORS = 3;
const ACTIVE_CRM_STATUSES = ["New", "Contacted"];

const getConfig = () => ({
  enabled: process.env.BROCHURE_FOLLOWUP_ENABLED === "true",
  maxPerDay: parseInt(process.env.BROCHURE_FOLLOWUP_MAX_PER_DAY || "50", 10),
  testNumbers: (process.env.BROCHURE_FOLLOWUP_TEST_NUMBERS || "")
    .split(",").map((n) => normalizePhone(n)).filter(Boolean),
  lang: process.env.BROCHURE_FOLLOWUP_LANG === "hi" ? "hi" : "en",
  templateLangCode: process.env.BROCHURE_FOLLOWUP_TEMPLATE_LANG_CODE || "en"
});

const istMinutesOfDay = (date) => {
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes();
  return (utcMin + IST_OFFSET_MIN) % 1440;
};

const isWithinSendingHours = (date) => {
  const m = istMinutesOfDay(date);
  return m >= SEND_START_MIN && m < SEND_END_MIN;
};

const istDayStart = (date) => {
  const shifted = new Date(date.getTime() + IST_OFFSET_MIN * 60000);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST_OFFSET_MIN * 60000);
};

const countSentSince = async (since) => {
  const res = await PlanLead.aggregate([
    { $match: { "followUp.messages.sentAt": { $gte: since } } },
    { $unwind: "$followUp.messages" },
    { $match: { "followUp.messages.sentAt": { $gte: since }, "followUp.messages.error": null } },
    { $count: "n" }
  ]);
  return res[0]?.n || 0;
};

// Decide what (if anything) is due for this brochure request right now.
// Returns { kind } to send, { stop: reason } to end the sequence, or null to wait.
const decideAction = (planLead, now) => {
  const firstViewedAt = planLead.firstViewedAt.getTime();
  const t = now.getTime();
  const stage = planLead.followUp?.stage || 0;

  if (t > firstViewedAt + TIMING.giveUpAfter) return { stop: "expired" };

  if (stage === 0) {
    return t >= firstViewedAt + TIMING.firstAfter ? { kind: "first" } : null;
  }

  if (stage === 1) {
    const firstMsg = (planLead.followUp.messages || []).find((m) => m.kind === "first" && !m.error);
    if (!firstMsg) return null;
    const firstSent = new Date(firstMsg.sentAt).getTime();
    const viewedAgain = planLead.lastViewedAt && new Date(planLead.lastViewedAt).getTime() > firstSent;

    if (viewedAgain && t >= firstSent + TIMING.repeatViewAfterFirstMsg) return { kind: "repeat_view" };
    if (t >= Math.max(firstViewedAt + TIMING.reminderAfterView, firstSent + TIMING.reminderAfterFirstMsg)) {
      return { kind: "reminder" };
    }
  }
  return null;
};

const FOLLOWUP_STATUS_TEXT = {
  first: "WhatsApp offer sent",
  reminder: "WhatsApp reminder sent",
  repeat_view: "Repeat-view message sent"
};

const stopSequence = async (planLead, reason, crmText) => {
  console.log(`[FollowUp] Stopped for ${planLead.name} (${planLead.plan_interest}, PlanLead ${planLead._id}): ${reason}`);
  await PlanLead.updateOne({ _id: planLead._id }, { $set: { "followUp.stoppedReason": reason } });
  if (crmText && planLead.crmLeadId) {
    await Lead.updateOne({ _id: planLead.crmLeadId }, { $set: { followUpStatus: crmText } });
  }
};

const processLead = async (app, planLead, now, config) => {
  const action = decideAction(planLead, now);
  if (!action) return false;
  if (action.stop) {
    await stopSequence(planLead, action.stop, null);
    return false;
  }

  const to = normalizePhone(planLead.whatsapp || planLead.phone);
  if (!to) return false;
  if (config.testNumbers.length && !config.testNumbers.includes(to)) {
    console.log(`[FollowUp] Skipped ${to} (PlanLead ${planLead._id}): not in BROCHURE_FOLLOWUP_TEST_NUMBERS`);
    return false;
  }

  // Parent has messaged us since opening the brochure → a human takes it from here.
  // (Older chats don't count: repeat requests keep their original createdAt.)
  const replied = await Message.exists({
    userNumber: { $in: phoneVariants(to) },
    direction: "incoming",
    timestamp: { $gte: planLead.firstViewedAt }
  });
  if (replied) {
    await stopSequence(planLead, "replied (parent messaged us after opening the brochure)", "Parent replied on WhatsApp");
    return false;
  }

  // Make sure the CRM lead exists and is still open
  let crmLead = planLead.crmLeadId ? await Lead.findById(planLead.crmLeadId) : null;
  if (!crmLead) crmLead = await linkPlanLeadToCrm(planLead);
  if (crmLead && !ACTIVE_CRM_STATUSES.includes(crmLead.status)) {
    await stopSequence(planLead, `crm_status (CRM lead is "${crmLead.status}")`, null);
    return false;
  }

  // Atomically claim this stage so a second server instance can't double-send
  const stage = planLead.followUp?.stage || 0;
  const claimed = await PlanLead.findOneAndUpdate(
    { _id: planLead._id, "followUp.stage": stage === 0 ? { $in: [0, null] } : stage, "followUp.optedOut": { $ne: true } },
    { $set: { "followUp.stage": stage + 1 } },
    { returnDocument: "after" }
  );
  if (!claimed) return false;

  const lang = action.kind === "first" ? config.lang : "en";
  const templateName = TEMPLATES[action.kind][lang] || TEMPLATES[action.kind].en;
  const firstName = String(planLead.name || "there").trim().split(/\s+/)[0];

  try {
    const { wa_id } = await sendWhatsAppTemplate({
      app,
      to,
      templateName,
      // Language the templates are registered under in WhatsApp Manager (all are "English" today,
      // including the Hindi-text one), not the language of the text itself
      languageCode: config.templateLangCode,
      variables: [firstName, planLead.plan_interest],
      senderName: "Brochure Follow-up",
      contactName: planLead.name
    });

    await PlanLead.updateOne(
      { _id: planLead._id },
      { $push: { "followUp.messages": { kind: action.kind, templateName, sentAt: new Date(), wa_id } } }
    );
    if (crmLead) {
      const set = { followUpStatus: FOLLOWUP_STATUS_TEXT[action.kind] };
      if (crmLead.status === "New") set.status = "Contacted";
      await Lead.updateOne({ _id: crmLead._id }, { $set: set });
    }
    console.log(`[FollowUp] Sent ${templateName} to ${to} (PlanLead ${planLead._id})`);
    return true;
  } catch (err) {
    const errorText = JSON.stringify(err.response?.data?.error || err.message).slice(0, 500);
    console.error(`[FollowUp] ${templateName} to ${to} failed:`, errorText);

    // Give the stage back so it retries next run, unless it keeps failing
    const failures = (planLead.followUp?.messages || []).filter((m) => m.kind === action.kind && m.error).length + 1;
    const update = {
      $push: { "followUp.messages": { kind: action.kind, templateName, sentAt: new Date(), error: errorText } },
      $set: { "followUp.stage": stage }
    };
    if (failures >= MAX_SEND_ERRORS) update.$set["followUp.stoppedReason"] = "send_failed";
    await PlanLead.updateOne({ _id: planLead._id }, update);
    return false;
  }
};

let isRunning = false;

const runBrochureFollowUps = async (app, now = new Date()) => {
  const config = getConfig();
  if (!config.enabled || isRunning) return;
  if (!isWithinSendingHours(now)) return;

  isRunning = true;
  try {
    let budget = config.maxPerDay - (await countSentSince(istDayStart(now)));
    if (budget <= 0) return;

    const candidates = await PlanLead.find({
      firstViewedAt: { $ne: null, $gte: new Date(now.getTime() - TIMING.giveUpAfter - HOUR) },
      "followUp.stage": { $not: { $gte: 2 } }, // also matches older leads with no followUp yet
      "followUp.optedOut": { $ne: true },
      "followUp.stoppedReason": null
    }).sort({ firstViewedAt: 1 }).limit(200);

    for (const planLead of candidates) {
      if (budget <= 0) break;
      try {
        const sent = await processLead(app, planLead, now, config);
        if (sent) budget -= 1;
      } catch (err) {
        console.error(`[FollowUp] Error on PlanLead ${planLead._id}:`, err.message);
      }
    }
  } catch (err) {
    console.error("[FollowUp] Job error:", err.message);
  } finally {
    isRunning = false;
  }
};

module.exports = { runBrochureFollowUps, decideAction, isWithinSendingHours, istDayStart, TEMPLATES };
