const mongoose = require("mongoose");

// One problem parents and children face that CuTe works on. The website builds a hub page
// (/problems-we-solve) and one page per problem (/problems/<slug>) from these, like blogs.
// Admins manage them in the dashboard ("Problems"). Trending order comes from `daily`.
const dailySchema = new mongoose.Schema({
  day: { type: String, required: true },   // "YYYY-MM-DD" (UTC)
  views: { type: Number, default: 0 },
  meToo: { type: Number, default: 0 },     // "This is us too" taps
}, { _id: false });

const problemSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true },
  title: { type: String, required: true },          // in a parent's words, e.g. "My child is on a screen all day"
  quote: { type: String, default: "" },             // what parents tell us, shown in quotes
  summary: { type: String, default: "" },           // one line, also the page's meta description (<= 160)
  category: { type: String, default: "" },
  ages: { type: [String], default: [] },            // "4-6", "7-14", "15-19"
  signs: { type: [String], default: [] },           // what parents notice
  why: { type: String, default: "" },               // paragraphs separated by a blank line
  howWeHelp: { type: [String], default: [] },
  tryAtHome: { type: [String], default: [] },
  tags: { type: [String], default: [] },            // extra search words (Hindi/Hinglish welcome)
  links: { type: [{ label: String, url: String, _id: false }], default: [] }, // "Read more" (blogs, program pages)
  status: { type: String, enum: ["draft", "published"], default: "draft" },
  pinned: { type: Boolean, default: false },        // always at the top of "Trending"
  publishedAt: { type: Date },
  daily: { type: [dailySchema], default: [] },      // last 60 days only
  totalViews: { type: Number, default: 0 },
  totalMeToo: { type: Number, default: 0 },
}, { timestamps: true });

problemSchema.index({ status: 1 });

module.exports = mongoose.models.Problem || mongoose.model("Problem", problemSchema);
