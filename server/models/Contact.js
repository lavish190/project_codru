const mongoose = require('mongoose');

// 🚨 This line forces Mongoose to forget the old "broken" schema
// if (mongoose.models.Contact) {
//     delete mongoose.models.Contact;
// }

const contactSchema = new mongoose.Schema({
    phoneNumber: { type: String, required: true, },
    name: { type: String, default: "New Student" },
    lastMessage: { type: String },
    lastSeen: { type: Date, default: Date.now },
    isArchived: { type: Boolean, default: false },
    unreadCount: { type: Number, default: 0 },
    // "Other" folder: chats that are not real enquiries (e.g. other businesses' marketing).
    // otherReason: 'auto' = only unsupported messages so far, 'manual' = moved by the team.
    isOther: { type: Boolean, default: false },
    otherReason: { type: String, default: "" }
}, { timestamps: true });

module.exports = mongoose.models.Contact || mongoose.model('Contact', contactSchema);