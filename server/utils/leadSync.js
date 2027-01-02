// ==========================================
// LEAD SYNC: one CRM lead per person, whatever the source
// Website brochure requests (PlanLead) and WhatsApp chats (Lead) are matched by phone.
// ==========================================
const Contact = require("../models/Contact");
const Lead = require("../models/Lead");
const PlanLead = require("../models/planLeadSchema");
const Enquiry = require("../models/enquirySchema");
const MetaLead = require("../models/metaLeadSchema");
const User = require("../models/userSchema");
const sendAutoNotification = require("./notify");
const { normalizePhone, phoneVariants } = require("./phone");
const { withKeyLock } = require("./keyLock");
const { escapeRegex } = require("./regex");

// A refresh (or the PDF viewer's repeat range requests) within this window is not a new view
const VIEW_DEDUPE_MS = 30 * 60 * 1000;
// Repeat views tell the team at most this often (the view count still goes up every time)
const REPEAT_VIEW_ALERT_MS = 24 * 60 * 60 * 1000;

// Find or create the CRM lead for a brochure request and link the two records.
const linkPlanLeadToCrm = async (planLead) => {
  const waNumber = normalizePhone(planLead.whatsapp || planLead.phone);
  const callNumber = normalizePhone(planLead.phone);
  const variants = [...new Set([...phoneVariants(waNumber), ...phoneVariants(callNumber)])];
  if (variants.length === 0) return null;

  const findLead = () => Lead.findOne({ phoneNumber: { $in: variants } }).sort({ createdAt: 1 });
  let lead = await findLead();
  let created = false;

  if (!lead) {
    // Two requests at once (e.g. two brochure requests) must not both create a lead (FU6):
    // only one creates it under the lock; the other then finds it.
    lead = await withKeyLock(`crm-lead:${waNumber || callNumber}`, async () => {
      const existing = await findLead();
      if (existing) return existing;
      created = true;
      return Lead.create({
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
    });
  }
  if (!created) {
    const update = {
      $addToSet: {
        sources: "website",
        plansRequested: planLead.plan_interest,
        planLeadIds: planLead._id
      }
    };
    const set = {};
    // A real website request brings a chat filed under "Other" back as a lead
    if (lead.hidden) {
      set.hidden = false;
      await Contact.updateMany({ phoneNumber: { $in: variants } }, { $set: { isOther: false, otherReason: "" } });
    }
    if (!lead.email) set.email = planLead.email;
    // WhatsApp-only leads are often named after the phone number or "New Student"
    if (!lead.name || lead.name === lead.phoneNumber || lead.name === "New Student") set.name = planLead.name;
    if (Object.keys(set).length) update.$set = set;
    lead = await Lead.findByIdAndUpdate(lead._id, update, { returnDocument: "after" });
  }

  if (!planLead.crmLeadId || String(planLead.crmLeadId) !== String(lead._id)) {
    await PlanLead.updateOne({ _id: planLead._id }, { $set: { crmLeadId: lead._id } });
    planLead.crmLeadId = lead._id;
  }
  return lead;
};

const indiaDay = (date) => new Date(date || Date.now())
  .toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

// Find the CRM lead for this phone and put the note on top of its notes, or create it.
// Returns { lead, created }, or null without a usable phone.
const addNoteToCrmLead = async ({ phone, name, email, note, source, contactId, statusText, reopen }) => {
  const variants = phoneVariants(phone);
  if (variants.length === 0) return null;

  const findLead = () => Lead.findOne({ phoneNumber: { $in: variants } }).sort({ createdAt: 1 });
  let lead = await findLead();
  let created = false;

  if (!lead) {
    // Same lock key as brochure requests, so a brochure request and a message at the
    // same moment still make one lead
    lead = await withKeyLock(`crm-lead:${phone}`, async () => {
      const existing = await findLead();
      if (existing) return existing;
      created = true;
      return Lead.create({
        name,
        phoneNumber: phone,
        email,
        status: "New",
        contactId,
        description: note,
        sources: [source],
        followUpStatus: reopen ? statusText : ""
      });
    });
  }

  if (!created) {
    const set = { description: lead.description ? `${note}\n\n${lead.description}` : note };
    if (!lead.email && email) set.email = email;
    // WhatsApp-only leads are often named after the phone number or "New Student"
    if (!lead.name || lead.name === lead.phoneNumber || lead.name === "New Student") set.name = name;
    if (reopen) {
      // A new message brings a chat filed under "Other" back as a lead
      if (lead.hidden) {
        set.hidden = false;
        await Contact.updateMany({ phoneNumber: { $in: variants } }, { $set: { isOther: false, otherReason: "" } });
      }
      if (lead.status === "Lost") set.status = "New";
      // Leads further along (call booked, enrolled) keep their own status line
      if (["New", "Contacted", "Lost"].includes(lead.status)) set.followUpStatus = statusText;
    }
    lead = await Lead.findByIdAndUpdate(lead._id, { $set: set, $addToSet: { sources: source } }, { returnDocument: "after" });
  }

  return { lead, created };
};

// Find or create the CRM lead for a website contact form message (one lead per phone).
// The message goes on top of the lead's notes. A Lost lead that writes again is fresh
// interest, so it reopens as New. `reopen: false` (old messages from the backfill) only
// adds the note and the source.
const ENQUIRY_STATUS_TEXT = "Wrote on the website contact form";
const linkEnquiryToCrm = async (enquiry, { reopen = true } = {}) => {
  const message = String(enquiry.message || "").trim().slice(0, 1500);
  const result = await addNoteToCrmLead({
    phone: normalizePhone(enquiry.countryCode ? `${enquiry.countryCode}${enquiry.phone}` : enquiry.phone),
    name: enquiry.name,
    email: enquiry.email,
    note: `Website message, ${indiaDay(enquiry.createdAt)}${enquiry.city ? ` (${enquiry.city})` : ""}: ${message}`,
    source: "website",
    contactId: `enquiry_${enquiry._id}`,
    statusText: ENQUIRY_STATUS_TEXT,
    reopen
  });
  if (!result) return null;

  const { lead } = result;
  if (enquiry._id && (!enquiry.crmLeadId || String(enquiry.crmLeadId) !== String(lead._id))) {
    await Enquiry.updateOne({ _id: enquiry._id }, { $set: { crmLeadId: lead._id } });
    enquiry.crmLeadId = lead._id;
  }
  return result;
};

// Same for the form on the booking page, when the parent asks for the code and again when the
// call is booked. The note has the layout of an ad form, so the CRM shows the answers in bold.
const CALL_FORM_STATUS_TEXT = "Started booking a call, code not entered";
const linkCallFormToCrm = async ({ name, phone, email, childAge, schooling, date }) => {
  const number = normalizePhone(phone);
  if (number.length < 10 || number.length > 15) return null;
  const oneLine = (text, max) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const wanted = new Date(date || NaN);
  const time = Number.isNaN(wanted.getTime()) ? "" : `${wanted.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} (India)`;
  const answers = [["Time they picked", time], ["Child's age", oneLine(childAge, 20)], ["Current schooling", oneLine(schooling, 500)]];
  const note = [`Discovery call form, ${indiaDay()}`, ...answers.filter(([, answer]) => answer).map(([question, answer]) => `${question}:\n${answer}`)].join("\n\n");

  return withKeyLock(`call-form:${number}`, async () => {
    // "Send again" and the booking itself send the same form: one note is enough
    const known = await Lead.exists({ phoneNumber: { $in: phoneVariants(number) }, description: { $regex: escapeRegex(note) } });
    if (known) return null;
    return addNoteToCrmLead({
      phone: number,
      name: oneLine(name, 100),
      email,
      note,
      source: "website",
      contactId: `call_form_${number}`,
      statusText: CALL_FORM_STATUS_TEXT,
      reopen: true
    });
  });
};

const adPlace = (metaLead) => (metaLead.platform === "instagram" ? "Instagram" : "Facebook");

// The note for an ad form: question on one line, answer on the next, then a blank line. The CRM
// shows the answers in bold and finds them by this layout (client/src/components/LeadNotes.tsx).
const adFormNote = (metaLead) => {
  const answers = metaLead.answers.map(({ question, answer }) => {
    const asked = question.replace(/\s+/g, " ").replace(/[:\s]+$/, "");
    return `${asked}${asked.endsWith("?") ? "" : ":"}\n${answer.trim().replace(/\n\s*\n/g, "\n")}`;
  });
  return [`${adPlace(metaLead)} ad form, ${indiaDay(metaLead.submittedAt)}`, ...answers].join("\n\n");
};

// Same for a parent who filled in the form inside a Facebook or Instagram ad (MetaLead).
const linkMetaLeadToCrm = async (metaLead) => {
  const result = await addNoteToCrmLead({
    phone: normalizePhone(metaLead.phone),
    name: metaLead.name || metaLead.phone,
    email: metaLead.email,
    note: adFormNote(metaLead),
    source: metaLead.platform,
    contactId: `meta_${metaLead.leadgenId}`,
    statusText: `Filled in the ${adPlace(metaLead)} ad form`,
    reopen: true
  });
  if (result) {
    await MetaLead.updateOne({ _id: metaLead._id }, { $set: { crmLeadId: result.lead._id } });
    metaLead.crmLeadId = result.lead._id;
  }
  return result;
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
    { returnDocument: "after" }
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

  // Let the team know someone is reading right now. The first view always alerts;
  // repeat views alert at most once a day per brochure request (FU9).
  try {
    let alert = isFirstView;
    if (!alert) {
      const dayAgo = new Date(now.getTime() - REPEAT_VIEW_ALERT_MS);
      const claimed = await PlanLead.updateOne(
        { _id: planLead._id, $or: [{ lastViewAlertAt: null }, { lastViewAlertAt: { $lte: dayAgo } }] },
        { $set: { lastViewAlertAt: now } }
      );
      alert = claimed.modifiedCount === 1;
    } else {
      await PlanLead.updateOne({ _id: planLead._id }, { $set: { lastViewAlertAt: now } });
    }
    if (!alert) return { counted: true, isFirstView, planLead };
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
const markDiscoveryCallBooked = async ({ phone, email, date, what = "Discovery call" }) => {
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
  // Only open leads get the note; Converted (enrolled) and Lost leads keep theirs (FU7)
  await Lead.updateMany(
    { $or: crmOr, status: "Trial Scheduled" },
    { $set: { followUpStatus: `${what} booked${when ? ` for ${when}` : ""}` } }
  );
};

module.exports = { linkPlanLeadToCrm, linkEnquiryToCrm, linkCallFormToCrm, linkMetaLeadToCrm, adFormNote, recordBrochureView, markDiscoveryCallBooked, VIEW_DEDUPE_MS };
