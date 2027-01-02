const mongoose = require('mongoose');

const leadSchema = new mongoose.Schema({
    contactId: { type: String, required: false },
    // Canonical format: digits with country code, e.g. "919876543210" (see utils/phone.js)
    phoneNumber: { type: String, required: true },
    description: { type: String, default: "" },
    name: { type: String },
    email: { type: String, default: "" },
    status: { 
        type: String, 
        enum: ['New', 'Contacted', 'Follow-up', 'Trial Scheduled', 'Converted', 'Lost'], // client: utils/leadStages.ts
        default: 'New' 
    },
    assignedTo: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // ✅ THIS IS AN ARRAY!
    notes: { type: String, default: "" },
    conversionValue: { type: Number, default: 0 }, // For tracking revenue later!

    // 🔗 Where this person reached us from: 'whatsapp', 'website', 'manual', 'facebook', 'instagram'
    sources: [{ type: String }],

    // 📄 Website brochure requests (one PlanLead per plan requested)
    plansRequested: [{ type: String }],
    planLeadIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PlanLead' }],
    brochureViewCount: { type: Number, default: 0 },
    lastBrochureViewAt: { type: Date, default: null },

    // 💬 Latest automated follow-up state, for the CRM card
    followUpStatus: { type: String, default: "" },

    // 📄 Last time the details and fees PDF was sent on WhatsApp (utils/leadDetails.js)
    details: {
        sentAt: { type: Date },
        sentBy: { type: String },
        waId: { type: String },   // finds the message, for "Delivered" or "Read"
        lang: { type: String },
        classSlug: { type: String }
    },

    // 📅 The Google Meet sent with the details (utils/leadMeeting.js). Its time and link are on the event.
    meeting: {
        event: { type: mongoose.Schema.Types.ObjectId, ref: 'EVENT' },
        topic: { type: String },
        minutes: { type: Number },
        timeZone: { type: String }   // the parent's
    },

    // Hidden from the CRM while its WhatsApp chat sits in the "Other" folder
    hidden: { type: Boolean, default: false }
}, { timestamps: true });

leadSchema.index({ phoneNumber: 1 });

// Still being talked to: no call booked, not enrolled, not lost
leadSchema.statics.OPEN_STAGES = ['New', 'Contacted', 'Follow-up'];

module.exports = mongoose.model('Lead', leadSchema);
