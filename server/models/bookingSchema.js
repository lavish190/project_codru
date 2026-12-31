const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema({
  // 1. Core Relations (Populate these to get the user's name/email/phone)
  parent: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  counselor: { type: mongoose.Schema.Types.ObjectId, ref: "Counselor", required: true },
  
  // 2. Scheduling Details
  date: { type: Date, required: true },
  time: { type: String, required: true }, 
  title: { type: String }, 
  status: { 
    type: String, 
    enum: ['scheduled', 'completed', 'cancelled', 'no-show', 'missed'], 
    default: 'scheduled' 
  },
  
  // 3. Frontend UI Helpers
  type: { type: String, default: 'discovery_call' }, // Can be 'assessment_test'
  color: { type: String, default: 'bg-brand-orange' }, 
  
  // ==========================================
  // 4. Google Calendar Sync Fields
  // ==========================================
  googleEventId: { type: String }, 
  meetLink: { type: String },      
  htmlLink: { type: String },  
  endDate: { type: Date }, // meeting end (UTC)
  // Saved only when Google didn't create the event at booking time, so the
  // calendar sync job (utils/bookingCalendarSync.js) can create it later.
  calendarRetry: {
    summary: { type: String },
    description: { type: String },
    attendees: [{ type: String }],
    attempts: { type: Number, default: 0 },
    lastError: { type: String },
  },
  // Our WhatsApp message with the call details (utils/bookingWhatsApp.js). Set only when the
  // parent ticked the box; triedAt = sent, or tried once.
  whatsapp: {
    type: new mongoose.Schema({
      to: { type: String },
      name: { type: String },
      timeZone: { type: String },
      triedAt: { type: Date, default: null },
    }, { _id: false }),
    default: undefined,
  },
  description: { type: String },   
  guests: [{ type: String }],      
  
  // 5. Attachments & Notifications
  attachments: [{
    title: String,
    fileUrl: String,
    fileId: String,
    mimeType: String
  }],
  reminderMinutes: { type: Number, default: 15 }, 
  reminderSent: { type: Boolean, default: false },

  // ==========================================
  // 6. Counselor Admissions Desk Controls
  // ==========================================
  counselorNotes: { type: String, default: "" },
  callType: { 
    type: String, 
    enum: ["google_meet", "phone_call", "in_person"], 
    default: "google_meet" 
  },
  // Set once the Meet attendance checker has looked at this call (so it asks the counselor only once)
  attendanceChecked: { type: Boolean, default: false },
  completedBy: { 
    type: String, 
    enum: ["auto_attendance", "counselor_manual", "none"], 
    default: "none" 
  }

}, { timestamps: true });

// Export the model safely
const Booking = mongoose.models.Booking || mongoose.model("Booking", bookingSchema);
module.exports = Booking;