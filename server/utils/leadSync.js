// ==========================================
// LEAD SYNC: one CRM lead per person, whatever the source
// Website brochure requests (PlanLead) and WhatsApp chats (Lead) are matched by phone.
// ==========================================
const Lead = require("../models/Lead");
const PlanLead = require("../models/planLeadSchema");
const User = require("../models/userSchema");
const sendAutoNotification = require("./notify");
const { normalizePhone, phoneVariants } = require("./phone");

// A refresh (or the PDF viewer's repeat range requests) within this window is not a new view
const VIEW_DEDUPE_MS = 30 * 60 * 1000;

// Find or create the CRM lead for a brochure request and link the two records.
const linkPlanLeadToCrm = async (planLead) => {
  const waNumber = normalizePhone(planLead.whatsapp || planLead.phone);
  const callNumber = normalizePhone(planLead.phone);
  const variants = [...new Set([...phoneVariants(waNumber), ...phoneVariants(callNumber)])];
  if (variants.length === 0) return null;

  let lead = await Lead.findOne({ phoneNumber: { $in: variants } }).sort({ createdAt: 1 });

  if (!lead) {
    lead = await Lead.create({
      name: planLead.name,
      phoneNumber: waNumber || callNumber,
      email: planLead.email,
      status: "New",
      contactId: `website_${planLead._id}`,
      description: `Requested the ${planLead.plan_interest} brochure on the website.`,
      sources: ["website"],
      plansRequested: [planLead.plan_interest],
      planLeadIds: [planLead._id]
    });
  } else {
    const update = {
      $addToSet: {
        sources: "website",
        plansRequested: planLead.plan_interest,
        planLeadIds: planLead._id
      }
    };
    const set = {};
    if (!lead.email) set.email = planLead.email;
    // WhatsApp-only leads are often named after the phone number or "New Student"
    if (!lead.name || lead.name === lead.phoneNumber || lead.name === "New Student") set.name = planLead.name;
    if (Object.keys(set).length) update.$set = set;
    lead = await Lead.findByIdAndUpdate(lead._id, update, { new: true });
  }

  if (!planLead.crmLeadId || String(planLead.crmLeadId) !== String(lead._id)) {
    await PlanLead.updateOne({ _id: planLead._id }, { $set: { crmLeadId: lead._id } });
    planLead.crmLeadId = lead._id;
  }
  return lead;
};

// Count a brochure view, ignoring repeats within 30 minutes.
// Returns { counted, isFirstView, planLead }.
const recordBrochureView = async (planLeadId, app) => {
  const now = new Date();
  const cutoff = new Date(now.getTime() - VIEW_DEDUPE_MS);

  // Atomic: only one request in a burst of PDF range requests wins the increment
  const planLead = await PlanLead.findOneAndUpdate(
    {
      _id: planLeadId,
      $or: [{ lastViewedAt: null }, { lastViewedAt: { $exists: false } }, { lastViewedAt: { $lte: cutoff } }]
    },
    { $inc: { viewCount: 1 }, $set: { lastViewedAt: now } },
    { new: true }
  );

  if (!planLead) return { counted: false, isFirstView: false, planLead: null };

  let isFirstView = false;
  if (!planLead.firstViewedAt) {
    const res = await PlanLead.updateOne(
      { _id: planLead._id, firstViewedAt: null },
      { $set: { firstViewedAt: now } }
    );
    isFirstView = res.modifiedCount === 1;
    if (isFirstView) planLead.firstViewedAt = now;
  }

  try {
    let crmLeadId = planLead.crmLeadId;
    if (!crmLeadId) {
      const lead = await linkPlanLeadToCrm(planLead);
      crmLeadId = lead?._id;
    }
    if (crmLeadId) {
      await Lead.updateOne(
        { _id: crmLeadId },
        { $inc: { brochureViewCount: 1 }, $set: { lastBrochureViewAt: now } }
      );
    }
  } catch (err) {
    console.error("[LeadSync] CRM view update failed:", err.message);
  }

  // Let the team know someone is reading right now
  try {
    const admins = await User.find({ isAdmin: true }).select("_id");
    const message = isFirstView
      ? `📖 ${planLead.name} just opened the ${planLead.plan_interest} brochure`
      : `🔁 ${planLead.name} opened the ${planLead.plan_interest} brochure again (view ${planLead.viewCount})`;
    await Promise.all(admins.map((a) => sendAutoNotification(app, a._id, message, "crm", "Sales Bot")));
  } catch (err) {
    console.error("[LeadSync] View notification failed:", err.message);
  }

  return { counted: true, isFirstView, planLead };
};

// A parent booked a discovery call in the app: stop brochure follow-ups and move the CRM lead on.
const markDiscoveryCallBooked = async ({ phone, email, date }) => {
  const variants = phoneVariants(phone);
  const cleanEmail = email ? String(email).toLowerCase().trim() : null;
  const or = [];
  if (variants.length) or.push({ whatsapp: { $in: variants } }, { phone: { $in: variants } });
  if (cleanEmail) or.push({ email: cleanEmail });
  if (!or.length) return;

  const planLeads = await PlanLead.find({ $or: or }).select("_id crmLeadId");
  if (planLeads.length) {
    await PlanLead.updateMany(
      { _id: { $in: planLeads.map((p) => p._id) }, "followUp.stoppedReason": null },
      { $set: { "followUp.stoppedReason": "booked_call" } }
    );
  }

  const crmIds = planLeads.map((p) => p.crmLeadId).filter(Boolean);
  const crmOr = [];
  if (crmIds.length) crmOr.push({ _id: { $in: crmIds } });
  if (variants.length) crmOr.push({ phoneNumber: { $in: variants } });
  if (!crmOr.length) return;

  const when = date
    ? new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "";
  await Lead.updateMany(
    { $or: crmOr, status: { $in: ["New", "Contacted"] } },
    { $set: { status: "Trial Scheduled" } }
  );
  await Lead.updateMany(
    { $or: crmOr },
    { $set: { followUpStatus: `Discovery call booked${when ? ` for ${when}` : ""}` } }
  );
};

module.exports = { linkPlanLeadToCrm, recordBrochureView, markDiscoveryCallBooked, VIEW_DEDUPE_MS };
