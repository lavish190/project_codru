// ==========================================
// FACEBOOK / INSTAGRAM AD LEADS
// Reads the forms parents fill in inside our ads and puts them in the CRM.
// It asks Meta every 2 minutes instead of using a webhook: a missed run catches up by
// itself, the first run brings in everything Meta still holds (90 days), and the Meta
// app doesn't have to be published.
//
// META_LEADS_TOKEN: a system user token for our own Facebook Page, with leads_retrieval,
// pages_show_list, pages_read_engagement, pages_manage_ads and ads_management.
// Without it this job does nothing.
// ==========================================
const axios = require("axios");
const MetaLead = require("../models/metaLeadSchema");
const User = require("../models/userSchema");
const sendAutoNotification = require("./notify");
const transporter = require("./transporter");
const { GRAPH_BASE } = require("./metaGraph");
const { normalizePhone } = require("./phone");
const { linkMetaLeadToCrm } = require("./leadSync");
const { metaLeadTemplate } = require("./metaLeadTemplate");

const OVERLAP_MS = 24 * 60 * 60 * 1000; // Meta can list a lead late, so look back a day each time
const ERROR_ALERT_MS = 24 * 60 * 60 * 1000;
const MAX_EMAIL_ATTEMPTS = 10;
const SEPARATE_ALERTS_UP_TO = 3; // more leads than this at once share one notification and email

const graphGet = async (path, token, params = {}) => {
  const items = [];
  let after;
  do {
    const { data } = await axios.get(`${GRAPH_BASE}/${path}`, {
      params: { limit: 100, ...params, ...(after ? { after } : {}) },
      headers: { Authorization: `Bearer ${token}` },
      timeout: 20000
    });
    items.push(...(data.data || []));
    after = data.paging?.next ? data.paging.cursors?.after : null;
  } while (after);
  return items;
};

const tidy = (text) => {
  const words = String(text || "").replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const CONTACT_TYPES = {
  full_name: "name", first_name: "first", last_name: "last",
  email: "email", phone: "phone", phone_number: "phone", whatsapp_number: "whatsapp"
};

// Meta's lead + the form's questions -> our fields, with readable questions and answers
const parseLead = (raw, form) => {
  const questions = new Map((form.questions || []).map((q) => [q.key, q]));
  const contact = {};
  const answers = [];
  for (const field of raw.field_data || []) {
    const question = questions.get(field.name);
    const value = (field.values || [])
      .map((v) => question?.options?.find((o) => o.key === v)?.value || String(v))
      .join(", ").trim();
    if (!value) continue;
    const type = CONTACT_TYPES[String(question?.type || "").toLowerCase()] || CONTACT_TYPES[field.name];
    if (type && !contact[type]) contact[type] = value;
    else answers.push({ question: question?.label || tidy(field.name), answer: value });
  }

  const phone = normalizePhone(contact.phone || contact.whatsapp);
  const whatsapp = normalizePhone(contact.whatsapp);
  if (whatsapp && whatsapp !== phone) answers.unshift({ question: "WhatsApp number", answer: `+${whatsapp}` });

  return {
    leadgenId: String(raw.id),
    formId: form.id,
    formName: form.name || "",
    adName: raw.ad_name || "",
    campaignName: raw.campaign_name || "",
    platform: raw.platform === "ig" ? "instagram" : "facebook",
    name: contact.name || [contact.first, contact.last].filter(Boolean).join(" "),
    phone: /^\d{8,15}$/.test(phone) ? phone : "",
    email: (contact.email || "").toLowerCase(),
    answers,
    submittedAt: new Date(raw.created_time)
  };
};

const fetchNewLeads = async (token) => {
  const newest = await MetaLead.findOne().sort({ submittedAt: -1 }).select("submittedAt").lean();
  const params = { fields: "id,created_time,ad_name,campaign_name,platform,field_data" };
  if (newest) {
    const since = Math.floor((newest.submittedAt.getTime() - OVERLAP_MS) / 1000);
    params.filtering = JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]);
  }

  const pages = await graphGet("me/accounts", token, { fields: "id,name,access_token" });
  if (!pages.length) throw new Error("The token can't see any Facebook Page. Assign the Page to the system user.");
  for (const page of pages) {
    const forms = await graphGet(`${page.id}/leadgen_forms`, page.access_token, { fields: "id,name,questions" });
    for (const form of forms) {
      for (const raw of await graphGet(`${form.id}/leads`, page.access_token, params)) {
        const lead = parseLead(raw, form);
        await MetaLead.updateOne({ leadgenId: lead.leadgenId }, { $setOnInsert: lead }, { upsert: true });
      }
    }
  }
};

const getAdmins = () => User.find({ isAdmin: true, isBanned: { $ne: true } }).select("_id email");

const who = (lead) => lead.name || (lead.phone ? `+${lead.phone}` : "a parent");

const notifyAdmins = async (app, leads, admins) => {
  const place = leads[0].platform === "instagram" ? "Instagram" : "Facebook";
  const message = leads.length === 1
    ? `📣 New ${place} ad lead: ${who(leads[0])}${leads[0].crmLeadId ? "" : " (no phone number, details are in the email)"}`
    : `📣 ${leads.length} new leads from your ads: ${leads.slice(0, 3).map(who).join(", ")} and ${leads.length - 3} more`;
  await Promise.all(admins.map((a) => sendAutoNotification(app, a._id, message, "crm", "Ad leads")));
  await MetaLead.updateMany({ _id: { $in: leads.map((l) => l._id) } }, { $set: { notifiedAt: new Date() } });
};

const emailAdmins = async (leads, admins) => {
  const ids = { _id: { $in: leads.map((l) => l._id) } };
  const to = [...new Set([process.env.EMAIL, ...admins.map((a) => a.email)].filter(Boolean).map((e) => e.toLowerCase()))];
  try {
    await transporter.sendMail({
      from: process.env.EMAIL,
      to: to.join(", "),
      subject: (leads.length === 1 ? `📣 New ad lead: ${who(leads[0])}` : `📣 ${leads.length} new leads from your ads`).replace(/[\r\n]+/g, " "),
      html: metaLeadTemplate(leads)
    });
    await MetaLead.updateMany(ids, { $set: { emailedAt: new Date() } });
  } catch (err) {
    await MetaLead.updateMany(ids, { $inc: { emailAttempts: 1 } });
    console.error("[MetaLeads] Email failed, will try again:", err.message);
  }
};

const inGroups = (leads) => (leads.length > SEPARATE_ALERTS_UP_TO ? [leads] : leads.map((l) => [l]));

// Each step is remembered on the lead, so one that fails is tried again on the next run
const handleSavedLeads = async (app) => {
  for (const lead of await MetaLead.find({ crmLeadId: null, phone: { $ne: "" } }).sort({ submittedAt: 1 })) {
    try {
      await linkMetaLeadToCrm(lead);
    } catch (err) {
      console.error("[MetaLeads] CRM link failed, will try again:", err.message);
    }
  }

  const ready = { $or: [{ crmLeadId: { $ne: null } }, { phone: "" }] };
  const toNotify = await MetaLead.find({ ...ready, notifiedAt: null }).sort({ submittedAt: 1 });
  const toEmail = await MetaLead.find({ ...ready, emailedAt: null, emailAttempts: { $lt: MAX_EMAIL_ATTEMPTS } }).sort({ submittedAt: 1 });
  if (!toNotify.length && !toEmail.length) return;
  const admins = await getAdmins();
  for (const group of inGroups(toNotify)) await notifyAdmins(app, group, admins);
  for (const group of inGroups(toEmail)) await emailAdmins(group, admins);
};

let running = false;
let lastErrorAlertAt = 0;

const syncMetaLeads = async (app) => {
  const token = process.env.META_LEADS_TOKEN;
  if (!token || running) return;
  running = true;
  try {
    try {
      await fetchNewLeads(token);
    } catch (err) {
      const metaError = err.response?.data?.error;
      console.error("[MetaLeads] Could not read leads:", metaError?.message || err.message);
      // Meta refused (expired token, missing permission): tell admins, at most once a day.
      // Short network or Meta outages and rate limits clear by themselves.
      const refused = metaError ? [10, 100, 102, 190].includes(metaError.code) || (metaError.code >= 200 && metaError.code < 300) : !err.isAxiosError;
      if (refused && Date.now() - lastErrorAlertAt > ERROR_ALERT_MS) {
        lastErrorAlertAt = Date.now();
        const message = "⚠️ New Facebook ad leads can't reach the CRM right now. Check Meta's Leads Centre until this is fixed.";
        await Promise.all((await getAdmins()).map((a) => sendAutoNotification(app, a._id, message, "crm", "Ad leads")));
      }
    }
    await handleSavedLeads(app);
  } catch (err) {
    console.error("[MetaLeads] Sync failed:", err.message);
  } finally {
    running = false;
  }
};

module.exports = { syncMetaLeads, parseLead };
