const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const router = express.Router();
const Contact = require('../models/Contact');
const Message = require('../models/Message');
const User = require("../models/userSchema"); 
const sendAutoNotification = require("../utils/notify");
const multer = require('multer');
const FormData = require('form-data');
const Lead = require('../models/Lead');
const Task = require('../models/Task');
const authenticate = require("../middleware/authenticate"); // Import it
const crypto = require('crypto');
const { blanksIn } = require("../utils/templateText");
const { requireStaff, STAFF_ROOM } = require("../middleware/requireRole");

// Inbox, contacts, templates and leads are for the CuTe team only
const staffOnly = [authenticate, requireStaff];

// <img>/<a> tags can't send headers, so the media proxy also accepts ?token=<jwt>
const tokenFromQuery = (req, res, next) => {
    if (!req.headers.authorization && typeof req.query.token === 'string') {
        req.headers.authorization = `Bearer ${req.query.token}`;
    }
    next();
};

// Live inbox updates go only to staff sockets (see "join-staff" in app.js)
const emitToStaff = (req, event, data) => {
    const io = req.app && req.app.get("io");
    if (io) io.to(STAFF_ROOM).emit(event, data);
};

// Meta signs every webhook POST with the app secret (X-Hub-Signature-256)
let warnedNoAppSecret = false;
const isValidMetaSignature = (req) => {
    const secret = process.env.WHATSAPP_APP_SECRET || process.env.FACEBOOK_APP_SECRET; // same Meta app serves both
    if (!secret) {
        if (!warnedNoAppSecret) {
            console.warn("⚠️ WHATSAPP_APP_SECRET / FACEBOOK_APP_SECRET not set: WhatsApp webhook signatures are NOT being checked.");
            warnedNoAppSecret = true;
        }
        return true;
    }
    const header = req.get('x-hub-signature-256') || '';
    if (!req.rawBody || !header.startsWith('sha256=')) return false;
    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
    const a = Buffer.from(header);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const Template = require('../models/Template');
const upload = multer({ storage: multer.memoryStorage() });
const { sendWhatsAppTemplate } = require('../utils/whatsappSender');
const { GRAPH_BASE, getPhoneNumberId } = require('../utils/metaGraph');
const { phoneVariants, normalizePhone } = require('../utils/phone');
const { MESSAGES } = require('../utils/leadDetails');
const { TEMPLATE_NAME: BOOKING_TEMPLATE } = require('../utils/bookingWhatsApp');
const { handleFollowUpReply } = require('../utils/followUpReplies');

// ==========================================
// 1. GET: FETCH CHAT HISTORY
// ==========================================
router.get('/chats/:userNumber', staffOnly, async (req, res) => {
    try {
        const { userNumber } = req.params;
        // We find messages where userNumber matches the student's phone
        const messages = await Message.find({ userNumber }).sort({ timestamp: 1 });
        res.status(200).json(messages);
    } catch (error) {
        res.status(500).json({ error: "Failed to load chat history." });
    }
});

// ==========================================
// 2. POST: SEND MANUAL REPLY
// ==========================================
// WhatsApp allows free-form messages only within 24 hours of the parent's last message.
// After that only an approved template can be sent (W10).
const WINDOW_MS = 24 * 60 * 60 * 1000;
const OUTSIDE_WINDOW_ERROR = "It's been more than 24 hours since this person last messaged, so WhatsApp only allows a template message now. Send a template instead.";
const isOutsideWindow = async (to) => {
    const last = await Message.findOne({ userNumber: { $in: [String(to), ...phoneVariants(to)] }, direction: 'incoming' })
        .sort({ timestamp: -1, createdAt: -1 }).select('timestamp createdAt').lean();
    const at = last ? new Date(last.timestamp || last.createdAt) : null;
    return !at || Date.now() - at.getTime() > WINDOW_MS;
};
// Meta's own answer when the window has closed (error 131047 "Re-engagement message")
const isWindowError = (error) => error?.response?.data?.error?.code === 131047;

router.post('/send', staffOnly, async (req, res) => {
    try {
        // 1. Grab 'to' and 'messageBody' from the React frontend
        const { to, messageBody } = req.body; 

        if (!to || !messageBody) {
            return res.status(400).json({ error: "Phone number and message are required." });
        }
        if (await isOutsideWindow(to)) {
            return res.status(400).json({ error: OUTSIDE_WINDOW_ERROR, code: "outside_24h_window" });
        }

        const botNumberId = getPhoneNumberId();

        // 2. Send via Meta API
        const response = await axios({
            method: "POST",
            url: `${GRAPH_BASE}/${botNumberId}/messages`,
            data: {
                messaging_product: "whatsapp",
                to: to,
                text: { body: messageBody },
            },
            headers: { 
                "Content-Type": "application/json",
                "Authorization": `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`
            },
            // 🚨 AXIOS v1.16+ FIX: Prevents large text strings from triggering payload limits
            maxBodyLength: Infinity,
            maxContentLength: Infinity
        });

        if (response.data && response.data.messages) {
            // 3. Save to Message collection
            const savedMessage = await Message.create({
                wa_id: response.data.messages[0].id,
                senderName: "Admin (CuTe)",
                userNumber: to, // Ensure this uses 'to'
                botNumberId: botNumberId,
                messageBody: messageBody,
                messageType: 'text',
                direction: 'outgoing',
                status: 'sent'
            });

            // 4. THE CRITICAL FIX: Update Contact using 'to' (not 'from'!)
            await Contact.findOneAndUpdate(
                { phoneNumber: to }, // or 'fromNumber' in webhook
                { 
                    $set: { 
                        lastMessage: messageBody, 
                        lastSeen: new Date(),
                        unreadCount: 0
                    }
                },
                { 
                    upsert: true, 
                    returnDocument: 'after', 
                    // THIS IS THE FIX: It tells Mongoose to ignore schema strictness here
                    strict: false 
                }
            );

            // 5. Emit to UI via Socket
            if (req.app && req.app.get("io")) {
                emitToStaff(req, "whatsapp_message_update", savedMessage);
            }

            // 6. Respond and STOP
            return res.status(200).json(savedMessage);
        }

    } catch (error) {
        console.error("Error in /send route:", error.response?.data || error.message);
        
        // Prevent the "Headers already sent" crash
        if (!res.headersSent) {
            if (isWindowError(error)) return res.status(400).json({ error: OUTSIDE_WINDOW_ERROR, code: "outside_24h_window" });
            return res.status(500).json({ error: "Failed to send message." });
        }
    }
});

// ==========================================
// 3. GET: WEBHOOK VERIFY (Keep as is)
// ==========================================
router.get('/webhook', (req, res) => {
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (token === process.env.WHATSAPP_VERIFY_TOKEN) return res.status(200).send(challenge);
    res.sendStatus(403);
});

// ==========================================
// 4. POST: RECEIVE WEBHOOK
// ==========================================
router.post('/webhook', async (req, res) => {
    if (!isValidMetaSignature(req)) {
        console.warn("🚫 WhatsApp webhook rejected: bad or missing X-Hub-Signature-256");
        return res.sendStatus(401);
    }
    res.sendStatus(200); // Always tell Meta "Got it!" first
    const body = req.body;
    if (body.object !== "whatsapp_business_account") return;

    // W6: Meta can batch several entries, changes, messages and statuses in one call.
    // Handle every one, in order.
    for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
            const value = change.value;
            if (!value) continue;
            for (const msg of value.messages || []) {
                const contactInfo = (value.contacts || []).find((c) => c.wa_id === msg.from) || value.contacts?.[0] || null;
                try {
                    await handleIncomingMessage(req, value, msg, contactInfo);
                } catch (e) {
                    console.error("❌ Webhook Messages Error:", e.message);
                }
            }
            for (const statusObj of value.statuses || []) {
                try {
                    await handleStatusUpdate(req, statusObj);
                } catch (e) {
                    console.error("❌ Status Webhook Error:", e.message);
                }
            }
        }
    }
});

// Move a chat in or out of the "Other" folder, and hide or show its CRM lead with it
const moveContactFolder = async (contact, toOther, reason) => {
    const updated = await Contact.findByIdAndUpdate(
        contact._id,
        { $set: { isOther: !!toOther, otherReason: toOther ? reason : "" } },
        { returnDocument: 'after' }
    );
    await Lead.updateMany(
        { phoneNumber: { $in: phoneVariants(contact.phoneNumber) } },
        { $set: { hidden: !!toOther } }
    );
    return updated;
};

// Plain words for message types we can't show as text (chat bubble and alerts)
const WA_TYPE_WORDS = {
    image: "a photo", document: "a document", audio: "a voice message", voice: "a voice message",
    video: "a video", sticker: "a sticker", location: "a location", contacts: "a contact card",
    reaction: "a reaction", button: "a button reply", interactive: "a reply",
    unsupported: "a message WhatsApp can't show here"
};
const waTypeWords = (type) => WA_TYPE_WORDS[type] || "a message WhatsApp can't show here";
const waTypeText = (msg, type) => {
    if (type === "audio" || type === "voice") return "🎤 Voice message";
    if (type === "video") return msg.video?.caption || "🎥 Video";
    if (type === "sticker") return "Sticker";
    if (type === "location") return `📍 ${[msg.location?.name, msg.location?.address].filter(Boolean).join(", ") || "Location"}`;
    if (type === "contacts") return `👤 ${msg.contacts?.[0]?.name?.formatted_name || "Contact card"}`;
    if (type === "reaction") return `Reacted ${msg.reaction?.emoji || ""}`.trim();
    return "[Message WhatsApp can't show here]";
};

// Names that only mean "we don't know this person's name yet"
const isPlaceholderName = (name, phone) => !name || name === "New Student" || name === "Unknown Student" || name === phone;

const handleIncomingMessage = async (req, value, msg, contactInfo) => {
    const fromNumber = msg.from;
    if (!fromNumber || !msg.id) return;

    // W6: Meta retries a delivery it isn't sure about. A message we've already saved is
    // skipped, so it can't be stored twice or re-run the follow-up replies.
    if (await Message.exists({ wa_id: msg.id })) return;

    const senderName = contactInfo?.profile?.name || "New Student";
    let msgText = "";
    const msgType = msg.type || "text";
    let mediaUrl = null;
    const BASE_URL = process.env.VITE_API || "https://api.curiousteamlearning.com";

    if (msgType === "text") {
        msgText = msg.text?.body || "";
    } else if (msgType === "image") {
        mediaUrl = `${BASE_URL}/media/${msg.image.id}`;
        msgText = msg.image.caption || "📷 Image";
    } else if (msgType === "document") {
        mediaUrl = `${BASE_URL}/media/${msg.document.id}`;
        msgText = msg.document.caption || msg.document.filename || "📄 Document";
    } else if (msgType === "button") {
        // Quick-reply tap on a template message (e.g. "Book free call")
        msgText = msg.button?.text || msg.button?.payload || "[Button]";
    } else if (msgType === "interactive") {
        msgText = msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || "[Interactive reply]";
    } else if (msgType === "unsupported") {
        // Meta sends this for things the API can't show (often other businesses'
        // marketing messages with carousels/cards, polls, view-once media)
        msgText = "[Message WhatsApp can't show here]";
    } else {
        msgText = waTypeText(msg, msgType);
    }

    let savedMessage;
    try {
        savedMessage = await Message.create({
            wa_id: msg.id,
            senderName,
            userNumber: fromNumber,
            botNumberId: value.metadata?.phone_number_id || getPhoneNumberId(),
            messageBody: msgText,
            messageType: msgType,
            mediaUrl,
            direction: 'incoming',
            status: 'received',
            timestamp: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date()
        });
    } catch (err) {
        if (err && err.code === 11000) return; // the same retry arrived twice at once
        throw err;
    }

    // Contact sidebar + unread count. W8: the WhatsApp profile name is used only when
    // we don't have a real name yet, so names the team edited are kept.
    const isJunkType = msgType === "unsupported";
    const existingContact = await Contact.findOne({ phoneNumber: fromNumber }).select("isOther otherReason").lean();
    let savedContact = await Contact.findOneAndUpdate(
        { phoneNumber: fromNumber },
        {
            $set: { lastMessage: msgText, lastSeen: new Date() },
            // A brand-new chat that opens with an unsupported message goes to "Other"
            $setOnInsert: { name: senderName, ...(isJunkType ? { isOther: true, otherReason: "auto" } : {}) },
            $inc: { unreadCount: 1 }
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, strict: false }
    );
    // An auto-filed chat comes back to the inbox as soon as a real message arrives.
    // A chat the team moved to Other by hand stays there.
    if (!isJunkType && existingContact?.isOther && existingContact.otherReason === "auto") {
        savedContact = await moveContactFolder(savedContact, false, "");
    }
    if (isPlaceholderName(savedContact.name, fromNumber) && !isPlaceholderName(senderName, fromNumber)) {
        savedContact = await Contact.findByIdAndUpdate(savedContact._id, { $set: { name: senderName } }, { returnDocument: 'after' });
    }

    // Chats in "Other" never become CRM leads, and nobody is pinged about them
    if (savedContact.isOther) {
        if (req.app.get("io")) emitToStaff(req, "whatsapp_message_update", savedMessage);
        return;
    }

    // One CRM lead per person: match website/manual leads saved with or without country code
    await Lead.findOneAndUpdate(
        { phoneNumber: { $in: phoneVariants(fromNumber) } },
        {
            $setOnInsert: {
                phoneNumber: fromNumber,
                contactId: savedContact._id,
                name: savedContact.name || fromNumber,
                status: 'New'
            },
            $addToSet: { sources: 'whatsapp' }
        },
        { upsert: true, setDefaultsOnInsert: true, sort: { createdAt: 1 } }
    );

    // Brochure follow-up: handle "Book free call" / "Ask a question" / "Not now" and stop the sequence
    try {
        await handleFollowUpReply(req.app, fromNumber, msgText, msgType);
    } catch (fuErr) {
        console.error("❌ Follow-up reply handling failed:", fuErr.message);
    }

    if (req.app.get("io")) emitToStaff(req, "whatsapp_message_update", savedMessage);

    try {
        const admins = await User.find({ isAdmin: true });
        const shownName = savedContact?.name || senderName;
        const previewText = msgText.length > 30 ? msgText.substring(0, 30) + "..." : msgText;
        await Promise.all(admins.map(admin =>
            sendAutoNotification(
                req.app,
                admin._id,
                `💬 WhatsApp: ${shownName} sent ${msgType === 'text' ? `"${previewText}"` : waTypeWords(msgType)}`,
                "whatsapp-crm",
                "WhatsApp Bot"
            )
        ));
    } catch (notifErr) {
        console.error("❌ Failed to trigger Admin WhatsApp notifications:", notifErr);
    }
};

const STATUS_RANK = { sent: 1, delivered: 2, read: 3 };

const handleStatusUpdate = async (req, statusObj) => {
    const wa_id = statusObj.id;
    const status = statusObj.status; // 'sent', 'delivered', 'read', 'failed'
    if (!wa_id || !status) return;
    const exactTime = new Date(Number(statusObj.timestamp) * 1000);

    const updateData = { status };
    if (status === 'failed') {
        const err = statusObj.errors?.[0];
        updateData.errorMessage = err?.code === 131047
            ? OUTSIDE_WINDOW_ERROR
            : (err?.error_data?.details || err?.message || err?.title || "WhatsApp could not deliver this message.");
    }
    if (status === 'delivered') updateData.deliveredAt = exactTime;
    if (status === 'read') updateData.readAt = exactTime;

    // Batched or retried statuses can arrive out of order: never move "read" back to "delivered"
    const lowerStates = Object.keys(STATUS_RANK).filter((k) => STATUS_RANK[k] < (STATUS_RANK[status] || 99));
    const filter = STATUS_RANK[status]
        ? { wa_id, status: { $in: [...lowerStates, 'received', null] } }
        : { wa_id };
    const updatedMessage = await Message.findOneAndUpdate(filter, { $set: updateData }, { returnDocument: 'after' });

    if (updatedMessage && req.app.get("io")) emitToStaff(req, "whatsapp_status_update", updatedMessage);
};

// ==========================================
// 5. GET: MASTER CONTACT LIST (Unified)
// ==========================================
router.get('/contacts', staffOnly, async (req, res) => {
    try {
        const contacts = await Contact.find({ isArchived: false })
                                      .sort({ lastSeen: -1 }) 
                                      .lean();
        
        const clean = contacts.map(c => ({
            _id: String(c._id),
            name: c.name || "Unknown Student",
            phoneNumber: String(c.phoneNumber || ""), 
            lastMessage: c.lastMessage || "",
            lastSeen: c.lastSeen || c.updatedAt,
            unreadCount: c.unreadCount || 0,
            isOther: !!c.isOther
        }));

        res.status(200).json(clean);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==========================================
// 5b. PUT: MOVE A CHAT TO / FROM THE "OTHER" FOLDER
// ==========================================
router.put('/contacts/:id/folder', staffOnly, async (req, res) => {
    try {
        const contact = await Contact.findById(req.params.id);
        if (!contact) return res.status(404).json({ error: "Chat not found." });
        const toOther = req.body?.folder === "other";
        const updated = await moveContactFolder(contact, toOther, toOther ? "manual" : "");
        res.json({ _id: String(updated._id), isOther: !!updated.isOther });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==========================================
// 6. POST: RESET UNREAD COUNT
// ==========================================
router.post('/contacts/reset-unread/:id', staffOnly, async (req, res) => {
    try {
        await Contact.findByIdAndUpdate(req.params.id, { 
            $set: { unreadCount: 0 } 
        });
        res.sendStatus(200);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ==========================================
// 7. POST: MANUALLY ADD A NEW CONTACT
// ==========================================
router.post('/contacts', staffOnly, async (req, res) => {
    try {
        const { name, phoneNumber } = req.body;
        
        if (!phoneNumber) {
            return res.status(400).json({ error: "Phone number is required." });
        }

        // W7: same number format and matching as the webhook (with or without +91)
        const cleanNum = normalizePhone(phoneNumber);
        if (!cleanNum) return res.status(400).json({ error: "Please enter a valid phone number." });
        const variants = phoneVariants(cleanNum);
        const existingContact = await Contact.findOne({ phoneNumber: { $in: variants } }).sort({ createdAt: 1 });
        const contactNum = existingContact?.phoneNumber || cleanNum;

        const savedContact = await Contact.findOneAndUpdate(
            { phoneNumber: contactNum },
            {
                $set: { name: name || cleanNum },
                $setOnInsert: {
                    lastMessage: "New Contact Added",
                    unreadCount: 0,
                    lastSeen: new Date()
                }
            },
            { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, strict: false }
        );

        await Lead.findOneAndUpdate(
            { phoneNumber: { $in: variants } },
            {
                $setOnInsert: {
                    phoneNumber: contactNum,
                    contactId: savedContact._id,
                    name: savedContact.name,
                    status: 'New'
                }
            },
            { upsert: true, setDefaultsOnInsert: true, sort: { createdAt: 1 } }
        );

        res.status(200).json(savedContact);
    } catch (error) {
        res.status(500).json({ error: "Failed to add contact." });
    }
});

// ==========================================
// 6. POST: SEND TEMPLATE MESSAGE
// ==========================================
router.post('/send-template', staffOnly, async (req, res) => {
    try {
        const { 
            to, 
            templateName, 
            languageCode = "en", 
            variables = [], 
            headerUrl = null 
        } = req.body;

        await sendWhatsAppTemplate({ app: req.app, to, templateName, languageCode, variables, headerUrl });

        res.status(200).json({ success: true });

    } catch (error) {
        console.error("Template Error:", error.response?.data || error.message);
        const meta = error.response?.data?.error;
        res.status(500).json({ error: meta ? `WhatsApp didn't accept it: ${meta.error_data?.details || meta.message}` : "Failed to send template" });
    }
});

// ==========================================
// 8. POST: SYNC TEMPLATES FROM META
// ==========================================
router.post('/templates/sync', staffOnly, async (req, res) => {
    try {
        const WABA_ID = process.env.WABA_ID; // 🚨 Add this to your .env file!
        const TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;

        // 1. Fetch all templates from Meta (every page)
        const metaTemplates = [];
        let nextUrl = `${GRAPH_BASE}/${WABA_ID}/message_templates?limit=100`;
        for (let page = 0; nextUrl && page < 20; page++) {
            const metaResponse = await axios.get(nextUrl, { headers: { Authorization: `Bearer ${TOKEN}` } });
            metaTemplates.push(...(metaResponse.data.data || []));
            nextUrl = metaResponse.data.paging?.next || null;
        }
        let addedCount = 0;
        let disabledCount = 0;

        // W9: a template Meta paused, rejected or disabled keeps its real status here, so
        // /templates/ready (APPROVED only) stops offering it. One deleted on Meta is marked too.
        const seen = new Set(metaTemplates.map((mt) => mt.name));
        for (const mt of metaTemplates) {
            if (mt.status === 'APPROVED') continue;
            const r = await Template.updateMany({ metaName: mt.name, metaStatus: { $ne: mt.status } }, { $set: { metaStatus: mt.status } });
            disabledCount += r.modifiedCount || 0;
        }
        if (seen.size > 0) {
            const r = await Template.updateMany({ metaName: { $nin: [...seen] }, metaStatus: { $ne: 'DELETED' } }, { $set: { metaStatus: 'DELETED' } });
            disabledCount += r.modifiedCount || 0;
        }

        // 2. Loop through Meta's approved templates
        for (const mt of metaTemplates) {
            if (mt.status !== 'APPROVED') continue;

            const hasImageHeader = mt.components.some(
                comp => comp.type === 'HEADER' && comp.format === 'IMAGE'
            );

            // NEW: Auto-detect if this template has a Flow button!
            const hasFlowButton = mt.components.some(
                comp => comp.type === 'BUTTONS' && comp.buttons.some(b => b.type === 'FLOW')
            );

            const body = mt.components.find((comp) => comp.type === 'BODY')?.text || "";
            const variableCount = blanksIn(body);

            const existing = await Template.findOne({ metaName: mt.name });

            if (!existing) {
                await Template.create({
                    metaName: mt.name,
                    displayName: mt.name.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
                    language: mt.language,
                    metaStatus: mt.status,
                    requiresImage: hasImageHeader,
                    body, variableCount,
                    isFlow: hasFlowButton, // Saves the Flow status!
                    headerImageUrl: "", 
                    isConfigured: !hasImageHeader 
                });
                addedCount++;
            } else {
                existing.metaStatus = mt.status;
                existing.isFlow = hasFlowButton; // Update existing ones
                existing.set({ body, variableCount });
                await existing.save();
            }
        } 

        res.status(200).json({ message: `Sync complete. Added ${addedCount} new templates${disabledCount ? `, ${disabledCount} no longer approved by Meta` : ""}.` });
    } catch (error) {
        console.error("Meta Sync Error:", error.response?.data || error.message);
        res.status(500).json({ error: "Failed to sync templates from Meta." });
    }
});

// ==========================================
// 9. GET: FETCH ONLY CONFIGURED TEMPLATES FOR UI
// ==========================================
router.get('/templates/ready', staffOnly, async (req, res) => {
    try {
        // This ensures the Chat UI only gets templates you have set up!
        const templates = await Template.find({
            isConfigured: true, metaStatus: 'APPROVED',
            // These need a PDF or a button link the chat can't fill in, so only the lead card and the booking send them
            metaName: { $nin: [...Object.values(MESSAGES).filter((m) => !m.noPdf).map((m) => m.templateName), BOOKING_TEMPLATE] }
        }).sort({ createdAt: -1 });
        res.status(200).json(templates);
    } catch (error) {
        res.status(500).json({ error: "Failed to load templates." });
    }
});

router.get('/templates', staffOnly, async (req, res) => {
    try {
        const templates = await Template.find({}).sort({ createdAt: -1 });
        res.status(200).json(templates);
    } catch (error) { res.status(500).json({ error: "Failed to load templates." }); }
});

router.post('/templates', staffOnly, async (req, res) => {
    try {
        const { displayName, metaName, language, headerImageUrl, buttonColor, variableCount, isVisible, sortOrder } = req.body;
        const savedTemplate = await Template.findOneAndUpdate(
            { metaName: metaName },
            {
                $set: {
                    displayName, language, headerImageUrl, buttonColor, variableCount, isVisible: isVisible !== false, sortOrder: sortOrder || 0,
                    isConfigured: true, // Marks it as ready for the Chat UI!
                    isActive: true
                }
            },
            { upsert: true, returnDocument: 'after' }
        );
        res.status(200).json(savedTemplate);
    } catch (error) { res.status(500).json({ error: "Failed to save template." }); }
});

// ==========================================
// 10. GET: SECURE MEDIA PROXY
// ==========================================
router.get('/media/:mediaId', tokenFromQuery, staffOnly, async (req, res) => {
    try {
        const { mediaId } = req.params;
        const TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;

        // 1. Ask Meta for the true download URL using the Media ID
        const metaResponse = await axios.get(`${GRAPH_BASE}/${mediaId}`, {
            headers: { Authorization: `Bearer ${TOKEN}` }
        });
        
        const mediaUrl = metaResponse.data.url;
        const mimeType = metaResponse.data.mime_type;

        // 2. Download the file from Meta and pipe it directly to your React frontend!
        const imageStream = await axios.get(mediaUrl, {
            headers: { Authorization: `Bearer ${TOKEN}` },
            responseType: 'stream'
        });

        res.setHeader('Content-Type', mimeType);
        imageStream.data.pipe(res);
    } catch (error) {
        console.error("Media Proxy Error:", error.message);
        res.status(500).send("Failed to load media.");
    }
});

// ==========================================
// 2.5 POST: SEND MEDIA (Image/Document)
// ==========================================
router.post('/send-media', staffOnly, upload.single('file'), async (req, res) => {
    try {
        const { to, messageBody, mediaType } = req.body; 
        const file = req.file;

        if (!to || !file) {
            return res.status(400).json({ error: "Phone number and file are required." });
        }
        if (await isOutsideWindow(to)) {
            return res.status(400).json({ error: OUTSIDE_WINDOW_ERROR, code: "outside_24h_window" });
        }

        const botNumberId = getPhoneNumberId();
        const TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;

        // 1. Upload File to Meta's Encrypted Vault
        const formData = new FormData();
        formData.append('file', file.buffer, file.originalname);
        formData.append('type', file.mimetype);
        formData.append('messaging_product', 'whatsapp');

        const mediaUploadRes = await axios.post(
            `${GRAPH_BASE}/${botNumberId}/media`,
            formData,
            { 
                headers: { ...formData.getHeaders(), Authorization: `Bearer ${TOKEN}` },
                // 🚨 AXIOS v1.16+ FIX: Explicitly allowed infinite binary streams
                maxBodyLength: Infinity,
                maxContentLength: Infinity
            }
        );

        const secureMediaId = mediaUploadRes.data.id;

        // 2. Send the Message using the Secure Media ID
        const payload = {
            messaging_product: "whatsapp",
            to: to,
            type: mediaType, // 'image' or 'document'
            [mediaType]: { id: secureMediaId }
        };

        // Meta only allows captions if we provide one
        if (messageBody && messageBody.trim()) {
            payload[mediaType].caption = messageBody; 
        }

        if (mediaType === 'document' && file.originalname) {
            payload.document.filename = file.originalname;
        }

        const response = await axios.post(
            `${GRAPH_BASE}/${botNumberId}/messages`,
            payload,
            { 
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
                // 🚨 AXIOS v1.16+ FIX: Explicitly settings roots here if captions run excessively long
                maxBodyLength: Infinity,
                maxContentLength: Infinity
            }
        );

        // 3. Save to CRM Database
        const BASE_URL = process.env.VITE_API || "https://api.curiousteamlearning.com";

        const savedMessage = await Message.create({
            wa_id: response.data.messages[0].id,
            senderName: "Admin (CuTe)",
            userNumber: to,
            botNumberId: botNumberId,
            messageBody: messageBody || "", // Make it blank instead of "[Sent image]" if no caption
            messageType: mediaType,
            mediaUrl: `${BASE_URL}/media/${secureMediaId}`, // USE THE LIVE URL HERE!
            direction: 'outgoing',
            status: 'sent',
            timestamp: new Date()
        });

        // 4. Update Contact Sidebar
        await Contact.findOneAndUpdate(
            { phoneNumber: to },
            { 
                $set: { 
                    lastMessage: mediaType === 'image' ? '📷 Image' : '📄 Document', 
                    lastSeen: new Date(),
                    unreadCount: 0
                }
            },
            { strict: false }
        );

        // 5. Emit to UI
        if (req.app.get("io")) emitToStaff(req, "whatsapp_message_update", savedMessage);

        res.status(200).json(savedMessage);

    } catch (error) {
        console.error("Error sending media:", error.response?.data || error.message);
        if (isWindowError(error)) return res.status(400).json({ error: OUTSIDE_WINDOW_ERROR, code: "outside_24h_window" });
        res.status(500).json({ error: "Failed to send media." });
    }
});

// ==========================================
// UPDATE LEAD STATUS & NOTIFY
// ==========================================
router.put('/leads/:id/status', staffOnly, async (req, res) => {
    try {
        const { status } = req.body;
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Lead not found." });
        
        const updatedLead = await Lead.findByIdAndUpdate(
            req.params.id,
            { $set: { status: status } },
            { returnDocument: 'after', runValidators: true }
        );
        if (!updatedLead) return res.status(404).json({ error: "Lead not found." });

        // CELEBRATION NOTIFICATION
        if (status === 'Converted') {
            try {
                // Find all CuTe Admins/Team to celebrate
                const admins = await User.find({ isCuTeTeam: true });
                const notifyPromises = admins.map(admin => 
                    sendAutoNotification(
                        req.app, 
                        admin._id, 
                        `🎉 Awesome! ${updatedLead.name} just converted!`, 
                        "crm", // dashboard view name (the "/crm" page doesn't exist)
                        "Sales Bot" 
                    )
                );
                await Promise.all(notifyPromises);
            } catch (notifErr) {
                console.error("Failed to send conversion notifications:", notifErr);
            }
        }

        res.status(200).json(updatedLead);
    } catch (error) {
        res.status(500).json({ error: "Failed to update lead status." });
    }
});

// ==========================================
// FETCH LEAD BY PHONE NUMBER (With Auto-Heal for old contacts)
// ==========================================
router.get('/leads/:phoneNumber', staffOnly, async (req, res) => {
    try {
        const cleanNum = String(req.params.phoneNumber).replace(/\D/g, "");
        // W7: match the lead saved with or without the country code (oldest first)
        const variants = [...new Set([cleanNum, ...phoneVariants(cleanNum)])];

        let lead = await Lead.findOne({ phoneNumber: { $in: variants } }).sort({ createdAt: 1 });
        
        // AUTO-HEAL: If no lead exists, let's create one using their existing Contact info!
        if (!lead) {
            const Contact = require('../models/Contact'); // Import Contact model locally
            const existingContact = await Contact.findOne({ phoneNumber: { $in: variants } });
            
            // Chats in the "Other" folder are not leads
            if (existingContact?.isOther) {
                return res.status(404).json({ error: "This chat is in Other, so it has no lead." });
            }
            if (existingContact) {
                lead = await Lead.create({
                    contactId: existingContact._id,
                    phoneNumber: existingContact.phoneNumber || cleanNum,
                    name: existingContact.name || cleanNum,
                    status: 'New' // Drop all old contacts into the 'New' stage
                });
            } else {
                return res.status(404).json({ error: "No contact found to create a lead from." });
            }
        }
        
        res.status(200).json(lead);
    } catch (error) {
        console.error("Lead Fetch Error:", error);
        res.status(500).json({ error: "Failed to fetch lead." });
    }
});

// ==========================================
// POST: CREATE NEW TASK
// ==========================================
router.post('/tasks', staffOnly, async (req, res) => {
    try {
        // Destructure priority from req.body
        const { title, description, dueDate, leadId, assignedStaff, addToCalendar, priority } = req.body;
        
        const cleanLeadId = leadId && leadId.trim() !== "" ? leadId : undefined;

        let assignedUserIds = [];
        if (assignedStaff && assignedStaff.length > 0) {
            const users = await User.find({ username: { $in: assignedStaff } });
            assignedUserIds = users.map(u => u._id);
        }

        const newTask = await Task.create({
            title,
            description,
            dueDate: dueDate ? new Date(dueDate) : undefined,
            leadId: cleanLeadId,
            assignedTo: assignedUserIds,
            isCalendarSynced: addToCalendar || false,
            priority: priority || 'Medium' // Save the priority!
        });

        const populatedTask = await Task.findById(newTask._id)
            .populate('leadId', 'name phoneNumber')
            .populate('assignedTo', 'name username photo');
        
        res.status(201).json(populatedTask);
    } catch (error) {
        console.error("Task Creation Error:", error);
        res.status(500).json({ error: "Failed to create task." });
    }
});

module.exports = router;