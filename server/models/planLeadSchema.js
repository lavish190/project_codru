const mongoose = require("mongoose");

const followUpMessageSchema = new mongoose.Schema({
    kind: { type: String, enum: ["first", "reminder", "repeat_view"], required: true },
    templateName: { type: String },
    sentAt: { type: Date, default: Date.now },
    wa_id: { type: String },
    error: { type: String }
}, { _id: false });

const planLeadSchema = new mongoose.Schema({
    name: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, required: true },
    whatsapp: { type: String, required: true },
    is_whatsapp: { type: Boolean, default: true },
    plan_interest: { type: String, required: true },
    
    // Links to an existing user if they are already registered on the platform!
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", default: null },

    // The unified CRM lead (models/Lead.js) this request belongs to
    crmLeadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    
    // We will save the unique tracking URL here for your records
    trackingUrl: { type: String },

    // 📈 Brochure view tracking (a refresh within 30 minutes is not a new view)
    viewCount: { type: Number, default: 0 },
    firstViewedAt: { type: Date, default: null },
    lastViewedAt: { type: Date, default: null },
    // Last time the team was alerted about a view (repeat views alert once a day)
    lastViewAlertAt: { type: Date, default: null },

    // 💬 Automated WhatsApp follow-up state
    followUp: {
        // 0 = nothing sent, 1 = first message sent, 2 = reminder / repeat-view sent (done)
        stage: { type: Number, default: 0 },
        optedOut: { type: Boolean, default: false },
        // stopped = parent replied, booked, or the lead moved on in the CRM
        stoppedReason: { type: String, default: null },
        // Last instant reply per button intent, so repeat taps get one reply + alert a day (FU3)
        lastBookReplyAt: { type: Date, default: null },
        lastQuestionReplyAt: { type: Date, default: null },
        messages: { type: [followUpMessageSchema], default: [] }
    }
}, { timestamps: true });

planLeadSchema.index({ firstViewedAt: 1, "followUp.stage": 1 });

module.exports = mongoose.model("PlanLead", planLeadSchema);
