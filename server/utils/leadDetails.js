// ==========================================
// "SEND DETAILS" ON A CRM LEAD
// The WhatsApp message a parent gets after our first call, with the details and fees PDF.
//
// Needs two approved templates in WhatsApp Manager (category Marketing, language English,
// header Document, no buttons). Their body text is MESSAGES below; what Meta approved wins
// over it, so the text can later be changed in WhatsApp Manager alone.
//   {{1}} parent's first name   {{2}} who sends it
//   {{3}} class, e.g. "Class 1" {{4}} end of the syllabus link, e.g. "nios/class-1"
//
// The PDF is the one uploaded from the Management page (models/LeadPdf.js). Until someone
// uploads one, it is assets/pdfs/guides/details-and-fees.pdf.
// ==========================================
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const LeadPdf = require("../models/LeadPdf");
const { GRAPH_BASE } = require("./metaGraph");
const { uploadWhatsAppFile, sendWhatsAppTemplate } = require("./whatsappSender");

const PDF_PATH = path.join(__dirname, "..", "assets", "pdfs", "guides", "details-and-fees.pdf");
const PDF_NAME = "CuTe-details-and-fees.pdf";
const PDF_KEY = "details-and-fees";

const getDetailsPdf = async () => {
  const uploaded = await LeadPdf.findOne({ key: PDF_KEY }).select("data");
  return uploaded?.data || fs.promises.readFile(PDF_PATH);
};

// Who replaced the PDF and when; empty while it is still the one that came with the app
const getDetailsPdfInfo = async () => {
  const uploaded = await LeadPdf.findOne({ key: PDF_KEY }).select("uploadedBy updatedAt").lean();
  return uploaded ? { uploadedBy: uploaded.uploadedBy, uploadedAt: uploaded.updatedAt } : {};
};

const isPdf = (buffer) => buffer.subarray(0, 1024).includes("%PDF-");

const replaceDetailsPdf = (data, uploadedBy) =>
  LeadPdf.updateOne({ key: PDF_KEY }, { $set: { data, uploadedBy } }, { upsert: true });

const MESSAGES = {
  hi: {
    label: "Hindi + English",
    templateName: "lead_details_fees_hi",
    anyClass: "Har class",
    body: `Namaste {{1}} ji, main {{2}}, Curious Team Learning se. Aapse baat karke achha laga.

Details aur fees PDF mein hain. Yahan aap dekh sakte hain ki hum kaise padhate hain:

▶️ Hamari asli class (Class 7 Maths): https://youtu.be/CtisKLQ7oMY
▶️ Aur classes: https://curiousteamlearning.com/real-classes
📘 {{3}} mein kya padhenge: https://curiousteamlearning.com/syllabus/{{4}}
🎓 Class 10 aur 12 ke board exam: https://curiousteamlearning.com/guides/nios-homeschooling-guide
👋 Hum kaun hain: https://curiousteamlearning.com/about

Videos bade bachchon ki classes ke hain. Aapke bachche ki class kaisi hogi, woh hum aapko 20 minute ki Google Meet par dikha denge. Yeh free hai.

Aapko kaun sa din aur time theek rahega?`,
  },
  en: {
    label: "English",
    templateName: "lead_details_fees",
    anyClass: "each class",
    body: `Hi {{1}}, this is {{2}} from Curious Team Learning. It was lovely talking to you.

The details and fees are in the PDF. Here you can see how we teach:

▶️ One of our real classes (Class 7 Maths): https://youtu.be/CtisKLQ7oMY
▶️ More classes: https://curiousteamlearning.com/real-classes
📘 What {{3}} covers: https://curiousteamlearning.com/syllabus/{{4}}
🎓 Class 10 and 12 board exams: https://curiousteamlearning.com/guides/nios-homeschooling-guide
👋 Who we are: https://curiousteamlearning.com/about

The videos are with older students. I can show you what your child's class would look like on a free 20-minute Google Meet.

Which day and time would suit you?`,
  },
};

const isClassSlug = (slug) => /^(lkg|ukg|class-([1-9]|1[0-2]))$/.test(slug);
const classLabel = (slug) => (slug.startsWith("class-") ? `Class ${slug.slice(6)}` : slug.toUpperCase());

// A plain first name only: it goes into a message with our name on it
const cleanFirstName = (name) =>
  String(name || "").trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’.-]/gu, "").slice(0, 30);

/**
 * What Meta says about each message: { hi: { status, language, body }, en: {...} }.
 * status is Meta's own (APPROVED, PENDING, REJECTED, PAUSED...), "MISSING" when it was never
 * made, or "UNKNOWN" when Meta didn't answer.
 */
const getTemplateStates = async () => {
  let found = null;
  try {
    const res = await axios.get(`${GRAPH_BASE}/${process.env.WABA_ID}/message_templates`, {
      params: { name: "lead_details_fees", fields: "name,status,language,components", limit: 50 },
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
      timeout: 8000,
    });
    found = res.data?.data || [];
  } catch (err) {
    console.error("[LeadDetails] Template check failed:", err.response?.data?.error?.message || err.message);
  }
  return Object.fromEntries(Object.entries(MESSAGES).map(([lang, m]) => {
    const mine = (found || []).filter((t) => t.name === m.templateName);
    const t = mine.find((x) => x.status === "APPROVED") || mine[0];
    return [lang, {
      status: found ? t?.status || "MISSING" : "UNKNOWN",
      language: t?.language || "en",
      body: t?.components?.find((c) => c.type === "BODY")?.text || m.body,
    }];
  }));
};

const fill = (body, variables) => body.replace(/\{\{(\d)\}\}/g, (all, n) => variables[n - 1] ?? all);

const sendLeadDetails = async ({ app, to, lang, state, firstName, senderName, classSlug, contactName }) => {
  const variables = [
    firstName,
    senderName,
    classSlug ? classLabel(classSlug) : MESSAGES[lang].anyClass,
    classSlug ? `nios/${classSlug}` : "nios",
  ];
  const documentId = await uploadWhatsAppFile(await getDetailsPdf(), PDF_NAME, "application/pdf");
  return sendWhatsAppTemplate({
    app, to, variables, contactName, senderName,
    templateName: MESSAGES[lang].templateName,
    languageCode: state.language,
    headerDocument: { id: documentId, filename: PDF_NAME },
    logText: `📄 ${PDF_NAME}\n\n${fill(state.body, variables)}`,
  });
};

module.exports = {
  MESSAGES, PDF_NAME, cleanFirstName, isClassSlug, getTemplateStates, sendLeadDetails,
  getDetailsPdf, getDetailsPdfInfo, isPdf, replaceDetailsPdf,
};
