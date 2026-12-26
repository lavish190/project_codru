const mongoose = require("mongoose");

// ==========================================
// SYLLABUS TRACKER DATA
// The library: LibrarySyllabus (one per syllabus) + MasterNode (its subjects, chapters, topics).
// A person:    UserSyllabus (one per syllabus they track) + UserNode.
//
// Someone who adds a library syllabus gets only a UserSyllabus that points to it. UserNode then
// keeps just their changes: a tick, a doubt, a new name, a removed topic, a topic of their own.
// utils/syllabusTree.js puts the two together. Nothing is copied.
//
// Rows from before Dec 2026, and syllabuses typed or imported by hand, have no masterId:
// each row is a complete topic of its own and keeps working exactly as before.
// ==========================================
const { ObjectId } = mongoose.Schema.Types;

const librarySyllabusSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  category: { type: String, default: "Other", trim: true },
  description: { type: String, default: "", trim: true },
  order: { type: Number, default: 1000 },
  // Classes where each student takes only some of the subjects: nothing is picked for them
  pickSubjects: { type: Boolean, default: false },
  // false = not shown in the library (deleted by an admin, or a snapshot). People who
  // already track it keep it.
  listed: { type: Boolean, default: true },

  // Content that ships with the app (utils/syllabusLibrary.js)
  key: { type: String },
  version: { type: Number },
  editedAt: { type: Date }, // an admin changed it here, so app updates leave it alone

  // Snapshot: a hand-made syllabus frozen at the moment it was given or copied, so every
  // copy can point to one set of topics instead of repeating them
  snapshotOf: { type: ObjectId, ref: "UserSyllabus" },
  hash: { type: String },
}, { timestamps: true });

librarySyllabusSchema.index({ name: 1 }, { unique: true, partialFilterExpression: { listed: true } });
librarySyllabusSchema.index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $type: "string" } } });
librarySyllabusSchema.index({ snapshotOf: 1, hash: 1 });

const LibrarySyllabus = mongoose.model("LibrarySyllabus", librarySyllabusSchema);

const masterNodeSchema = new mongoose.Schema({
  syllabus: { type: ObjectId, ref: "LibrarySyllabus", index: true },
  course: { type: String, required: true, index: true }, // the syllabus name, to read the data easily
  title: { type: String, required: true },
  parentId: { type: ObjectId, ref: "MasterNode", default: null },
  order: { type: Number, required: true, default: 0 },
  level: { type: Number, required: true }, // 1=Subject, 2=Chapter, 3=Topic...
  // Taken out of the library. Stays only for people who ticked it or added to it.
  archived: { type: Boolean, default: false },
});

const MasterNode = mongoose.model("MasterNode", masterNodeSchema);

const userSyllabusSchema = new mongoose.Schema({
  username: { type: String, required: true },
  name: { type: String, required: true, trim: true },
  library: { type: ObjectId, ref: "LibrarySyllabus", default: null, index: true },
  // Anyone with the link can see the topics (never the ticks or doubts) and copy them
  shared: { type: Boolean, default: false },
  shareId: { type: String },
  givenBy: { type: String, default: "" }, // the teacher who gave it
  copiedFrom: {
    syllabus: { type: ObjectId, ref: "UserSyllabus" },
    username: { type: String },
  },
}, { timestamps: true });

userSyllabusSchema.index({ username: 1, name: 1 }, { unique: true });
userSyllabusSchema.index({ shareId: 1 }, { unique: true, partialFilterExpression: { shareId: { $type: "string" } } });

const UserSyllabus = mongoose.model("UserSyllabus", userSyllabusSchema);

const isOwnTopic = function () { return !this.masterId; };

const userNodeSchema = new mongoose.Schema({
  username: { type: String, required: true, index: true },
  course: { type: String, required: true, index: true }, // the syllabus name, to read the data easily
  syllabus: { type: ObjectId, ref: "UserSyllabus", index: true }, // old rows get this the first time they are read

  // Set when the row is a change to a library topic; empty for the person's own topics
  masterId: { type: ObjectId, ref: "MasterNode" },

  title: { type: String, required: isOwnTopic },
  parentId: { type: ObjectId, default: null }, // a UserNode, or the library topic it was added under
  order: { type: Number },
  level: { type: Number, required: isOwnTopic },

  status: { type: String, enum: ["not_started", "completed"], default: "not_started" },
  hasDoubt: { type: Boolean, default: false },
  doubtAt: { type: Date },
  doubtAlertAt: { type: Date }, // last time the teacher was told about this doubt
  lastUpdated: { type: Date },

  isCustom: { type: Boolean, default: false }, // added for this student, not from the master
  removed: { type: Boolean }, // a library topic this person took out
});

userNodeSchema.index({ username: 1, syllabus: 1 });
userNodeSchema.index({ syllabus: 1, masterId: 1 }, { unique: true, partialFilterExpression: { masterId: { $type: "objectId" } } });

const UserNode = mongoose.model("UserNode", userNodeSchema);

module.exports = { LibrarySyllabus, MasterNode, UserSyllabus, UserNode };
