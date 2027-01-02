// ==========================================
// "SEND DETAILS" ON A CRM LEAD
// The WhatsApp message a parent gets after our first call, with the details and fees PDF.
//
// Needs approved templates in WhatsApp Manager (category Marketing, language English,
// header Document, no buttons). Their body text is MESSAGES below; what Meta approved wins
// over it, so the text can later be changed in WhatsApp Manager alone.
//   {{1}} parent's first name   {{2}} who sends it
//   {{3}} class, e.g. "Class 1" {{4}} end of the syllabus link, e.g. "nios/class-1"
// In the messages with a fixed time ("timed"):
//   {{3}} day and time          {{4}} end of the Google Meet link, e.g. "abc-defg-hij"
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
const { blanksIn, fill } = require("./templateText");

const PDF_PATH = path.join(__dirname, "..", "assets", "pdfs", "guides", "details-and-fees.pdf");
const PDF_NAME = "CuTe Learning Details.pdf";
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

// topic: what the message offers next. "teacher" is the child's free first meeting; "meet" is a
// discovery call with us before that. Each comes in two kinds: one asks which day suits the parent,
// the "timed" one gives the day, time and Google Meet link (utils/leadMeeting.js makes them).
const TOPICS = { teacher: "First meeting with the teacher", meet: "Discovery call on Google Meet" };
const TOPIC_MINUTES = { teacher: 45, meet: 30 };
const MEETING_TITLES = { teacher: "First meeting with the teacher", meet: "Discovery call" };
const MESSAGES = {
  hi: {
    topic: "teacher",
    label: "Hindi + English",
    templateName: "lead_details_fees_hi",
    anyClass: "Har class",
    body: `Hi {{1}} ji, main {{2}}, Curious Team Learning se. Aapse baat karke achha laga.

Details aur fees upar PDF mein hain. Hamari website par bhi sab details hain, aur classes ke videos bhi jo aap dekh sakte hain: https://curiousteamlearning.com

Agla step bachche ki teacher ke saath free first meeting hai. Aapko bas hamare bheje hue link se join karna hai.

Aapke liye weekday theek rahega ya weekend? Koi bhi question ho toh aap humse yahin puch sakte hain.`,
  },
  en: {
    topic: "teacher",
    label: "English",
    templateName: "lead_details_fees",
    anyClass: "each class",
    body: `Hi {{1}}, this is {{2}} from Curious Team Learning. It was lovely talking to you.

The details and fees are in the PDF above. Our website has all the details too, along with videos of our classes: https://curiousteamlearning.com

The next step is a free first meeting between your child and the teacher. You only need to join from the link we send.

Would a weekday or the weekend be easier for you? If you have any questions, you can ask us here.`,
  },
  meet_hi: {
    topic: "meet",
    label: "Hindi + English",
    templateName: "lead_details_meet_hi",
    anyClass: "Har class",
    body: `Hi {{1}} ji, main {{2}}, Curious Team Learning se. Aapse baat karke achha laga.

Details aur fees upar PDF mein hain. Hamari website par bhi sab details hain, aur classes ke videos bhi jo aap dekh sakte hain: https://curiousteamlearning.com

Agla step hamare saath ek free Google Meet call hai, jismein hum aapke bachche ke baare mein detail mein baat karenge. Aapko bas hamare bheje hue link se join karna hai.

Aapke liye weekday theek rahega ya weekend? Koi bhi question ho toh aap humse yahin puch sakte hain.`,
  },
  meet_en: {
    topic: "meet",
    label: "English",
    templateName: "lead_details_meet",
    anyClass: "each class",
    body: `Hi {{1}}, this is {{2}} from Curious Team Learning. It was lovely talking to you.

The details and fees are in the PDF above. Our website has all the details too, along with videos of our classes: https://curiousteamlearning.com

The next step is a free Google Meet call with us, to talk about your child in more detail. You only need to join from the link we send.

Would a weekday or the weekend be easier for you? If you have any questions, you can ask us here.`,
  },
  time_hi: {
    topic: "teacher",
    timed: true,
    label: "Hindi + English",
    templateName: "lead_details_time_hi",
    anyClass: "Har class",
    body: `Hi {{1}} ji, main {{2}}, Curious Team Learning se. Aapse baat karke achha laga.

Details aur fees upar PDF mein hain. Hamari website par bhi sab details hain, aur classes ke videos bhi jo aap dekh sakte hain: https://curiousteamlearning.com

Bachche ki teacher ke saath free first meeting {{3}} ko hai.

Is link se join karein: https://meet.google.com/{{4}}

Agar yeh time theek nahi hai ya koi bhi question ho, toh aap humein yahin bata sakte hain.`,
  },
  time_en: {
    topic: "teacher",
    timed: true,
    label: "English",
    templateName: "lead_details_time",
    anyClass: "each class",
    body: `Hi {{1}}, this is {{2}} from Curious Team Learning. It was lovely talking to you.

The details and fees are in the PDF above. Our website has all the details too, along with videos of our classes: https://curiousteamlearning.com

The free first meeting between your child and the teacher is on {{3}}.

You can join from this link: https://meet.google.com/{{4}}

If this time doesn't suit you, or you have any questions, you can tell us here.`,
  },
  meet_time_hi: {
    topic: "meet",
    timed: true,
    label: "Hindi + English",
    templateName: "lead_details_meet_time_hi",
    anyClass: "Har class",
    body: `Hi {{1}} ji, main {{2}}, Curious Team Learning se. Aapse baat karke achha laga.

Details aur fees upar PDF mein hain. Hamari website par bhi sab details hain, aur classes ke videos bhi jo aap dekh sakte hain: https://curiousteamlearning.com

Hamare saath aapki free Google Meet call {{3}} ko hai. Ismein hum aapke bachche ke baare mein detail mein baat karenge.

Is link se join karein: https://meet.google.com/{{4}}

Agar yeh time theek nahi hai ya koi bhi question ho, toh aap humein yahin bata sakte hain.`,
  },
  meet_time_en: {
    topic: "meet",
    timed: true,
    label: "English",
    templateName: "lead_details_meet_time",
    anyClass: "each class",
    body: `Hi {{1}}, this is {{2}} from Curious Team Learning. It was lovely talking to you.

The details and fees are in the PDF above. Our website has all the details too, along with videos of our classes: https://curiousteamlearning.com

Your free Google Meet call with us is on {{3}}. We'll talk about your child in more detail.

You can join from this link: https://meet.google.com/{{4}}

If this time doesn't suit you, or you have any questions, you can tell us here.`,
  },
};

// Only the time and the link, no PDF or fees. It is a Utility template, because WhatsApp limits how
// many Marketing messages one person gets and holds the longer ones back for some parents.
const MEETING_ONLY = {
  timed: true,
  noPdf: true,
  label: "Only the time",
  templateName: "lead_meeting_confirmed",
  anyClass: "",
  body: `Hi {{1}}, this is {{2}} from Curious Team Learning.

Your meeting is booked for {{3}}.

Join with this link: https://meet.google.com/{{4}}

If you need to change the time, reply to this message.`,
};
MESSAGES.time_short = { topic: "teacher", ...MEETING_ONLY };
MESSAGES.meet_time_short = { topic: "meet", ...MEETING_ONLY };

const isClassSlug = (slug) => /^(lkg|ukg|class-([1-9]|1[0-2]))$/.test(slug);
const classLabel = (slug) => (slug.startsWith("class-") ? `Class ${slug.slice(6)}` : slug.toUpperCase());

// A plain first name only: it goes into a message with our name on it
const cleanFirstName = (name) =>
  String(name || "").trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’.-]/gu, "").slice(0, 30);

/**
 * What Meta says about each message: { hi: { status, language, body }, en: {...}, ... }.
 * status is Meta's own (APPROVED, PENDING, REJECTED, PAUSED...), "MISSING" when it was never
 * made, or "UNKNOWN" when Meta didn't answer.
 */
const getTemplateStates = async () => {
  let found = null;
  try {
    const res = await axios.get(`${GRAPH_BASE}/${process.env.WABA_ID}/message_templates`, {
      params: { name: "lead_", fields: "name,status,language,category,components", limit: 100 },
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
      category: t?.category,
      body: t?.components?.find((c) => c.type === "BODY")?.text || m.body,
    }];
  }));
};

const sendLeadDetails = async ({ app, to, lang, state, firstName, senderName, classSlug, contactName, meeting }) => {
  const variables = (meeting ? [firstName, senderName, meeting.when, meeting.link.split("/").pop()] : [
    firstName,
    senderName,
    classSlug ? classLabel(classSlug) : MESSAGES[lang].anyClass,
    classSlug ? `nios/${classSlug}` : "nios",
  ]).slice(0, blanksIn(state.body)); // Meta refuses more values than the message has blanks
  const { noPdf } = MESSAGES[lang];
  const documentId = noPdf ? null : await uploadWhatsAppFile(await getDetailsPdf(), PDF_NAME, "application/pdf");
  return sendWhatsAppTemplate({
    app, to, variables, contactName, senderName,
    templateName: MESSAGES[lang].templateName,
    languageCode: state.language,
    headerDocument: noPdf ? null : { id: documentId, filename: PDF_NAME },
    logText: `${noPdf ? "" : `📄 ${PDF_NAME}\n\n`}${fill(state.body, variables)}`,
  });
};

module.exports = {
  MESSAGES, TOPICS, TOPIC_MINUTES, MEETING_TITLES, PDF_NAME, cleanFirstName, isClassSlug, getTemplateStates, sendLeadDetails,
  getDetailsPdf, getDetailsPdfInfo, isPdf, replaceDetailsPdf,
};
