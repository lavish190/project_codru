// ==========================================
// SHARED WHATSAPP SENDERS
// Used by the CRM routes (router/whatsapp.js) and the brochure follow-up job.
// Every send is logged to the Message collection so it shows in the app's WhatsApp inbox.
// ==========================================
const axios = require("axios");
const FormData = require("form-data");
const Message = require("../models/Message");
const Contact = require("../models/Contact");
const Template = require("../models/Template");

const { GRAPH_BASE, getPhoneNumberId } = require("./metaGraph");
const { fill } = require("./templateText");

const postToMeta = (payload) =>
  axios.post(
    `${GRAPH_BASE}/${getPhoneNumberId()}/messages`,
    payload,
    {
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
      // 🚨 AXIOS v1.16+ FIX: Safeguards variable arrays from strict length boundaries
      maxBodyLength: Infinity,
      maxContentLength: Infinity
    }
  );

// Gives Meta a file to send; returns its media id
const uploadWhatsAppFile = async (buffer, filename, contentType) => {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", contentType);
  form.append("file", buffer, { filename, contentType });
  const res = await axios.post(`${GRAPH_BASE}/${getPhoneNumberId()}/media`, form, {
    headers: { ...form.getHeaders(), Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
    maxBodyLength: Infinity,
    maxContentLength: Infinity
  });
  return res.data.id;
};

const { STAFF_ROOM } = require("../middleware/requireRole");

const broadcast = (app, event, data) => {
  const io = app && app.get && app.get("io");
  // Inbox updates go only to staff sockets (see "join-staff" in app.js)
  if (io) io.to(STAFF_ROOM).emit(event, data);
};

// Keeps the inbox chat list in step: the inbox lists contacts, so every send must
// create/update the contact, or a first message to a new number has no chat (FU4).
const touchContact = (to, lastMessage, contactName) =>
  Contact.findOneAndUpdate(
    { phoneNumber: to },
    {
      $set: { lastMessage, lastSeen: new Date() },
      ...(contactName ? { $setOnInsert: { name: contactName } } : {})
    },
    { upsert: true, returnDocument: "after", strict: false }
  );

const sendWhatsAppTemplate = async ({ app, to, templateName, languageCode = "en", variables = [], headerUrl = null, headerDocument = null, logText = null, buttonUrlSuffix = null, senderName = "System Template", contactName = null }) => {
  const components = [];

  // 1. DYNAMIC HEADER
  if (headerUrl && headerUrl.trim() !== "") {
    let mediaType = "image";
    const lowerUrl = headerUrl.toLowerCase();
    if (lowerUrl.match(/\.(pdf|doc|docx|ppt|pptx|xls|xlsx)$/i)) mediaType = "document";
    else if (lowerUrl.match(/\.(mp4|3gp|mov|avi)$/i)) mediaType = "video";
    components.push({ type: "header", parameters: [{ type: mediaType, [mediaType]: { link: headerUrl } }] });
  }

  // A file already uploaded to Meta: { id, filename }
  if (headerDocument) components.push({ type: "header", parameters: [{ type: "document", document: headerDocument }] });

  // 2. BODY VARIABLES
  if (variables.length > 0) {
    components.push({ type: "body", parameters: variables.map((text) => ({ type: "text", text: String(text) })) });
  }

  // End of the link on the template's first button, when that link has a variable
  if (buttonUrlSuffix) {
    components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: encodeURIComponent(buttonUrlSuffix) }] });
  }

  // 3. WHATSAPP FLOW BUTTON (if the template is a Flow)
  const templateDoc = await Template.findOne({ metaName: templateName });
  if (templateDoc && templateDoc.isFlow) {
    components.push({
      type: "button",
      sub_type: "flow",
      index: "0",
      parameters: [{ type: "action", action: { flow_token: `crm_flow_${Date.now()}_${to}` } }]
    });
  }

  const template = { name: templateName, language: { code: languageCode } };
  if (components.length > 0) template.components = components;

  const response = await postToMeta({ messaging_product: "whatsapp", to, type: "template", template });
  const wa_id = response.data.messages[0].id;
  // The chat shows the words the parent got
  const sentText = logText || (templateDoc?.body ? fill(templateDoc.body, variables) : `[Template: ${templateName}]`);

  const savedMessage = await Message.create({
    wa_id,
    senderName,
    userNumber: to,
    messageBody: sentText,
    botNumberId: getPhoneNumberId(),
    messageType: "template",
    direction: "outgoing",
    status: "sent",
    timestamp: new Date()
  });
  try {
    await touchContact(to, sentText, contactName);
  } catch (err) {
    console.error("[WhatsApp] Contact update failed:", err.message);
  }
  broadcast(app, "whatsapp_message_update", savedMessage);

  return { wa_id, message: savedMessage };
};

// Free-form text: only allowed inside the 24-hour window after the parent last messaged us.
const sendWhatsAppText = async ({ app, to, body, senderName = "Sales Bot" }) => {
  const response = await postToMeta({ messaging_product: "whatsapp", to, text: { body } });
  const wa_id = response.data.messages[0].id;

  const savedMessage = await Message.create({
    wa_id,
    senderName,
    userNumber: to,
    botNumberId: getPhoneNumberId(),
    messageBody: body,
    messageType: "text",
    direction: "outgoing",
    status: "sent"
  });

  await touchContact(to, body);
  broadcast(app, "whatsapp_message_update", savedMessage);

  return { wa_id, message: savedMessage };
};

module.exports = { uploadWhatsAppFile, sendWhatsAppTemplate, sendWhatsAppText };
