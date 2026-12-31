const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

const userSchema = new mongoose.Schema({
  // ==========================================
  // 1. CORE IDENTITY & CONTACT
  // ==========================================
  name: { type: String, required: true },
  username: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  authProvider: { type: String, default: "local" }, // Can be "local" or "google"
  googleId: { type: String }, // Stores their unique Google ID if they use it
  password: { type: String }, 
  photo: { type: String, default: "" },
  dob: { type: String }, 
  gender: { type: String, default: "male" },
  phone: { type: String },
  timeZone: { type: String }, // IANA zone last sent by the browser (e.g. "Asia/Kolkata")
  altPhone: { type: String },
  address: { type: String },
  // The two declarations in the profile (utils/consent.js), with the date of the last change
  declaration: { type: Boolean, default: false },
  declarationAt: { type: Date },
  promoConsent: { type: Boolean, default: false },
  promoConsentAt: { type: Date },

  // System Flags
  isEmailVerified: { type: Boolean, default: false },
  isAdmin: { type: Boolean, default: false },
  role: { type: String, default: "User" }, 
  askRole: { type: Boolean, default: false }, // new account that hasn't answered "What is your primary goal?" yet (Skip counts as an answer)
  isBanned: { type: Boolean, default: false },
  // Demo account: hidden from staff screens, search and the feed (utils/testAccounts.js)
  isTestAccount: { type: Boolean, default: false },
  // Bumped when the password changes; login tokens with an older version stop working (U10)
  tokenVersion: { type: Number, default: 0 },
  // Optional 4-digit PIN, asked when someone switches to this account on a shared device
  hasPin: { type: Boolean, default: false },
  pinHash: { type: String, select: false },
  socialOverride: { type: Boolean, default: false }, // 🚨 NEW: Admin toggle for student social media access

  // ==========================================
  // 2. SOCIAL & COMMUNITY 
  // ==========================================
  posts: [{ type: mongoose.Schema.Types.ObjectId, ref: "Post" }],
  savedPosts: [{ type: mongoose.Schema.Types.ObjectId, ref: "Post" }],
  followers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  following: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  
  // 1. IN-APP HISTORY (The "Bell" Icon)
  notifications: [{
    message: { type: String, required: true },
    link: { type: String, default: "" }, 
    type: { type: String, default: "info" }, 
    date: { type: String },
    isRead: { type: Boolean, default: false },
    triggeredBy: { type: String, default: "System" },
    actionType: { type: String }
  }],

  // 2. DEVICE ADDRESSES (The "Push" System)
  pushSubscriptions: [
    {
      endpoint: { type: String, required: true },
      keys: {
        p256dh: { type: String, required: true },
        auth: { type: String, required: true }
      }
    }
  ],

  // ==========================================
  // 3. ACADEMIC DETAILS
  // ==========================================
  classSemester: { type: String },
  schoolCollege: { type: String },
  subjects: [{ type: String }],
  
  activePlans: [{ type: String }], // Stores planIds like 'doubt-session'
  
  // Student-Specific Task Tracking
  tasks: [{
    week: String,
    question: String,
    answer: String,
    link: String,
  }],
  
  // ==========================================
  // 4. GUARDIAN DETAILS
  // ==========================================
  fatherName: { type: String },
  fatherOcc: { type: String },
  motherName: { type: String },
  motherOcc: { type: String },

  // ==========================================
  // 5. TEACHER-SPECIFIC DATA
  // ==========================================
  createdCourses: [{ type: mongoose.Schema.Types.ObjectId, ref: "Course" }],
  qualifications: { type: String },
  assignedTeacher: {
    type: String, // You can store the teacher's username or _id here
    default: ""
  },
  isVerifiedStaff: { type: Boolean, default: false },
  staffApprovalRequested: { type: Boolean, default: false },

  isVerifiedParent: { 
    type: Boolean, 
    default: false 
  },
  parentVerificationRequested: { 
    type: Boolean, 
    default: false 
  }, 

  isCuTeTeam: { 
    type: Boolean, 
    default: false 
  },

  dashboardLayout: [
    {
      id: { type: String, required: true }, // e.g., 'tasks', 'syllabus'
      w: { type: Number, default: 1 },      // Width: 1 (33%), 2 (66%), or 3 (100%)
      h: { type: String, default: 'md' },   // Height: 'sm', 'md', or 'lg'
      view: { type: String }                // How the card is drawn, e.g. 'circle' or 'bar' for the syllabus
    }
  ]

}, { timestamps: true });

// 🚨 PRE-SAVE HOOK FOR PASSWORD HASHING 🚨
userSchema.pre("save", async function () {
  if (this.isModified("password") && this.password) {
    this.password = await bcrypt.hash(this.password, 12);
  }
});

const User = mongoose.model("User", userSchema);
module.exports = User;