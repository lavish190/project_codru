// ==========================================
// SYLLABUS TRACKER
// /syllabuses  one person's syllabuses (their own, or a student's for the teacher)
// /library     syllabuses everyone can add; only admins change it
// /add, /give  take a copy for yourself, or give one to your students
// /shared      a syllabus opened from its link
// /insights    a teacher's students and the doubts they share
// Who may do what: middleware/syllabusAccess.js. How it is stored: models/syllabusNodeSchema.js.
// ==========================================
const express = require("express");
const mongoose = require("mongoose");
const authenticate = require("../middleware/authenticate");
const optionalAuth = require("../middleware/optionalAuth");
const syllabusAccess = require("../middleware/syllabusAccess");
const { requireAdmin, isVerifiedTeacher, canManageStudent } = require("../middleware/requireRole");
const User = require("../models/userSchema");
const { LibrarySyllabus, MasterNode, UserSyllabus } = require("../models/syllabusNodeSchema");
const store = require("../utils/syllabusStore");
const { SyllabusError, idOf, buildTree, summarise, readOutline, toOutline, planImport } = require("../utils/syllabusTree");
const { classInsights } = require("../utils/syllabusInsights");
const { findInLibrary } = require("../utils/librarySearch");
const { readPhotos } = require("../utils/syllabusScan");
const sendAutoNotification = require("../utils/notify");

const router = express.Router();
const BASE = "/dashboard/tracker";
const PERSON_FIELDS = "name username photo role assignedTeacher isBanned";

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof SyllabusError) return res.status(err.status).json({ error: err.message });
    console.error(`[Syllabus] ${req.method} ${req.path} failed:`, err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

const isStudent = (user) => String(user?.role || "").toLowerCase() === "student";
const fullName = (user) => user.name || user.username;
// Only a student's first name is ever shown to people outside
const publicName = (user) => (isStudent(user) ? fullName(user).trim().split(/\s+/)[0] : fullName(user));

// ==========================================
// WHAT THE APP GETS
// ==========================================
const topicsOf = (tree) => tree.nodes.map((n) => ({
  _id: n._id,
  title: n.title,
  parentId: n.parentId,
  ...(n.status === "completed" && { done: true }),
  ...(n.hasDoubt && { doubt: true }),
  ...(n.isCustom && { custom: true }),
  ...(n.library && { library: true }),
  ...(n.libraryTitle && { libraryTitle: n.libraryTitle }),
}));

// The same topics without anything personal
const structureOf = (tree) => tree.nodes.map(({ _id, title, parentId }) => ({ _id, title, parentId }));

const countsOf = (tree) => {
  const { total, completed, percent, openDoubts, lastActivity, subjects } = summarise(tree);
  return { total, completed, percent, openDoubts, lastActivity, subjects: subjects.length };
};

const describe = async (trees) => {
  const headers = trees.map((t) => t.header);
  const [libraries, people] = await Promise.all([
    LibrarySyllabus.find({ _id: { $in: headers.map((h) => h.library).filter(Boolean) } }).select("name category snapshotOf").lean(),
    User.find({ username: { $in: headers.flatMap((h) => [h.givenBy, h.copiedFrom?.username]).filter(Boolean) } }).select("name username role").lean(),
  ]);
  const libraryOf = new Map(libraries.map((l) => [idOf(l._id), l]));
  const personOf = new Map(people.map((p) => [p.username, publicName(p)]));
  return trees.map((tree) => {
    const h = tree.header;
    const library = libraryOf.get(idOf(h.library));
    return {
      _id: h._id,
      name: h.name,
      // The library syllabus it follows. A copy of someone's hand-made syllabus has none.
      library: library && !library.snapshotOf ? { _id: library._id, name: library.name, category: library.category } : null,
      shared: Boolean(h.shared),
      shareId: h.shared ? h.shareId : null,
      givenBy: personOf.get(h.givenBy) || "",
      copiedFrom: h.copiedFrom?.username !== h.givenBy ? personOf.get(h.copiedFrom?.username) || "" : "",
      createdAt: h.createdAt,
      updatedAt: h.updatedAt,
      ...countsOf(tree),
      topics: topicsOf(tree),
      removed: tree.removed,
    };
  });
};

const describeLibrary = (tree) => {
  const { _id, name, category, description, pickSubjects } = tree.header;
  return { _id, name, category, description, pickSubjects, topics: structureOf(tree), removed: tree.removed };
};

// ==========================================
// OPENING A SYLLABUS
// ==========================================
const DENIED = {
  view: "You can only open your own syllabus and your students'.",
  edit: "Only the student and their teacher can change this syllabus.",
  tick: "Only the student can tick their own topics.",
  solve: "Only the student and their teacher can clear a doubt.",
  share: "Only the owner can share this syllabus.",
};

const accessFor = async (req, username, need) => {
  const wanted = String(username || req.user.username);
  const owner = wanted === req.user.username ? req.user : await User.findOne({ username: wanted }).select(PERSON_FIELDS).lean();
  if (!owner) throw new SyllabusError("We couldn't find this person.", 404);
  const access = await syllabusAccess(req.user, owner);
  if (!access[need]) throw new SyllabusError(DENIED[need], 403);
  return { owner, access };
};

const openHeader = async (id) => {
  const header = mongoose.isValidObjectId(id) ? await UserSyllabus.findById(id).lean() : null;
  if (!header) throw new SyllabusError("This syllabus no longer exists.", 404);
  return header;
};

const openSyllabus = async (req, need) => {
  const header = await openHeader(req.params.id);
  return { header, ...(await accessFor(req, header.username, need)) };
};

const openLibrary = async (id) => {
  const library = mongoose.isValidObjectId(id) ? await LibrarySyllabus.findOne({ _id: id, listed: true }).lean() : null;
  if (!library) throw new SyllabusError("This syllabus is no longer in the library.", 404);
  return library;
};

const openShared = async (shareId) => {
  const header = await UserSyllabus.findOne({ shareId: String(shareId), shared: true }).lean();
  const owner = header && await User.findOne({ username: header.username }).select(PERSON_FIELDS).lean();
  if (!owner || owner.isBanned) throw new SyllabusError("This syllabus is not shared any more.", 404);
  return { header, owner };
};

// ==========================================
// MY SYLLABUSES
// ==========================================
router.get(`${BASE}/syllabuses`, authenticate, handle(async (req, res) => {
  const { owner, access } = await accessFor(req, req.query.username, "view");
  res.json({
    owner: { username: owner.username, name: fullName(owner), photo: owner.photo || "" },
    access,
    syllabuses: await describe(await store.treesOf([owner.username])),
  });
}));

const reply = async (res, header, extra = {}) => {
  const [syllabus] = await describe([await store.loadTree(await openHeader(header._id))]);
  res.json({ ...extra, syllabus });
};

router.post(`${BASE}/syllabuses`, authenticate, handle(async (req, res) => {
  const { owner } = await accessFor(req, req.body.username, "edit");
  const header = await store.createSyllabus(owner.username, req.body.name, readOutline(req.body.topics).outline);
  await reply(res.status(201), header);
}));

router.put(`${BASE}/syllabuses/:id`, authenticate, handle(async (req, res) => {
  const { header } = await openSyllabus(req, "edit");
  await store.renameSyllabus(header, req.body.name);
  await reply(res, header);
}));

router.delete(`${BASE}/syllabuses/:id`, authenticate, handle(async (req, res) => {
  const { header } = await openSyllabus(req, "edit");
  await store.deleteSyllabus(header);
  res.json({ deleted: true });
}));

router.put(`${BASE}/syllabuses/:id/sharing`, authenticate, handle(async (req, res) => {
  const { header } = await openSyllabus(req, "share");
  const shared = Boolean(req.body.shared);
  const shareId = await store.setSharing(header, shared);
  res.json({ shared, shareId: shared ? shareId : null });
}));

// "Physics: Projectile motion" (or just the subject when the doubt is on the subject itself)
const topicPath = (tree, node) => {
  let top = node;
  while (top.parentId) top = tree.byId.get(idOf(top.parentId));
  return top === node ? node.title : `${top.title}: ${node.title}`;
};

router.put(`${BASE}/syllabuses/:id/progress`, authenticate, handle(async (req, res) => {
  const updates = Array.isArray(req.body.updates) ? req.body.updates : [];
  const ticking = updates.some((u) => u?.status !== undefined || u?.hasDoubt);
  const { header, access } = await openSyllabus(req, ticking ? "tick" : "solve");
  const tree = await store.loadTree(header);
  const { saved, raised } = await store.saveProgress(tree, updates);
  res.json({ saved });

  if (access.self && raised.length && req.user.assignedTeacher) {
    const teacher = await User.findOne({ username: req.user.assignedTeacher }).select("_id").lean();
    const what = raised.length === 1 ? `a doubt in ${topicPath(tree, raised[0])}` : `${raised.length} doubts in ${header.name}`;
    if (teacher) sendAutoNotification(req.app, teacher._id, `🙋 ${fullName(req.user)} raised ${what}.`, "syllabus", req.user.username);
  }
}));

// ==========================================
// CHANGING TOPICS (the same for a person's syllabus and for the library)
// ==========================================
const topicRoutes = (path, guards, open) => {
  const edit = (change) => handle(async (req, res) => {
    const { tree, send } = await open(req);
    const extra = await change(tree, req);
    if (extra?.preview) return res.json(extra);
    await send(res, extra);
  });

  // topics: ["Motion", { title: "Forces", children: ["Friction"] }]
  router.post(`${path}/topics`, guards, edit(async (tree, req) => {
    const { outline, count } = readOutline(req.body.topics);
    if (!count) throw new SyllabusError("Please type a name.");
    return { counts: await store.addTopics(tree, req.body.parentId, outline) };
  }));
  router.put(`${path}/topics/:topicId`, guards, edit((tree, req) => store.renameTopic(tree, req.params.topicId, req.body.title)));
  router.delete(`${path}/topics/:topicId`, guards, edit((tree, req) => store.removeTopic(tree, req.params.topicId)));
  router.put(`${path}/order`, guards, edit((tree, req) => store.reorderTopics(tree, req.body.parentId, req.body.ids)));
  router.post(`${path}/restore`, guards, edit(async (tree, req) => ({ restored: await store.restoreTopics(tree, req.body.ids) })));

  // mode "add" keeps everything; "match" makes the syllabus exactly like the file
  router.post(`${path}/import`, guards, edit(async (tree, req) => {
    const { outline, count } = readOutline(req.body.topics);
    if (!count) throw new SyllabusError("We couldn't find any topics to import.");
    const { plan, counts } = planImport(tree, outline, { mode: req.body.mode === "match" ? "match" : "add" });
    if (req.body.preview) return { preview: true, counts };
    await store.applyPlan(tree, plan);
    return { counts };
  }));
};

topicRoutes(`${BASE}/syllabuses/:id`, [authenticate], async (req) => {
  const { header } = await openSyllabus(req, "edit");
  return { tree: await store.loadTree(header), send: (res, extra) => reply(res, header, extra) };
});

topicRoutes(`${BASE}/library/:id`, [authenticate, requireAdmin], async (req) => {
  const library = await openLibrary(req.params.id);
  return {
    tree: await store.loadLibraryTree(library),
    send: async (res, extra) => res.json({ ...extra, syllabus: describeLibrary(await store.loadLibraryTree(library)) }),
  };
});

// ==========================================
// THE LIBRARY
// ==========================================
router.get(`${BASE}/library`, authenticate, handle(async (req, res) => {
  const [libraries, sizes, subjects, mine] = await Promise.all([
    LibrarySyllabus.find({ listed: true }).sort({ order: 1, name: 1 }).lean(),
    MasterNode.aggregate([{ $match: { archived: { $ne: true } } }, { $group: { _id: "$syllabus", topics: { $sum: 1 } } }]),
    MasterNode.find({ level: 1, archived: { $ne: true } }).sort({ order: 1 }).select("syllabus title").lean(),
    UserSyllabus.find({ username: req.user.username, library: { $ne: null } }).select("library").lean(),
  ]);
  const sizeOf = new Map(sizes.map((s) => [idOf(s._id), s.topics]));
  const mineOf = new Map(mine.map((h) => [idOf(h.library), h._id]));
  const contentsOf = new Map(libraries.map((l) => [idOf(l._id), []]));
  subjects.forEach((s) => contentsOf.get(idOf(s.syllabus))?.push(s.title));
  res.json({
    syllabuses: libraries.map((l) => ({
      _id: l._id, name: l.name, category: l.category, description: l.description, pickSubjects: l.pickSubjects,
      contents: contentsOf.get(idOf(l._id)), // the names of its subjects
      subjects: contentsOf.get(idOf(l._id)).length,
      topics: sizeOf.get(idOf(l._id)) || 0,
      mine: mineOf.get(idOf(l._id)) || null,
    })),
  });
}));

// ?q= any words, &not= a library syllabus to leave out ("where else is this taught?")
router.get(`${BASE}/library/search`, authenticate, handle(async (req, res) => {
  res.json(await findInLibrary(String(req.query.q || "").slice(0, 300), { not: String(req.query.not || "") }));
}));

router.get(`${BASE}/library/:id`, authenticate, handle(async (req, res) => {
  const { username } = req.user;
  const library = await openLibrary(req.params.id);
  const students = isVerifiedTeacher(req.user) || req.user.isAdmin ? await User.find({ assignedTeacher: username }).select("username").lean() : [];
  const copies = await UserSyllabus.find({ library: library._id, username: { $in: [username, ...students.map((s) => s.username)] } }).select("username").lean();
  res.json({
    syllabus: describeLibrary(await store.loadLibraryTree(library)),
    mine: copies.find((c) => c.username === username)?._id || null,
    takenBy: copies.map((c) => c.username), // of this person and their students
  });
}));

const libraryFields = (body) => {
  const fields = {};
  if (body.name !== undefined) fields.name = store.cleanName(body.name);
  if (body.category !== undefined) fields.category = String(body.category).trim().slice(0, 60) || "Other";
  if (body.description !== undefined) fields.description = String(body.description).trim().slice(0, 300);
  if (body.pickSubjects !== undefined) fields.pickSubjects = Boolean(body.pickSubjects);
  return fields;
};
const nameTaken = (err, name) => (store.isDuplicate(err) ? new SyllabusError(`The library already has "${name}".`, 409) : err);

// From typed or imported topics, or from one of the admin's own syllabuses (syllabusId)
router.post(`${BASE}/library`, authenticate, requireAdmin, handle(async (req, res) => {
  let { outline } = readOutline(req.body.topics);
  const fields = libraryFields({ ...req.body, name: req.body.name ?? "" });
  if (req.body.syllabusId) {
    const header = await openHeader(req.body.syllabusId);
    await accessFor(req, header.username, "view");
    outline = toOutline(await store.loadTree(header));
  }
  let library;
  try {
    library = (await LibrarySyllabus.create({ ...fields, editedAt: new Date() })).toObject();
  } catch (err) {
    throw nameTaken(err, fields.name);
  }
  const empty = buildTree(library, [], [], true);
  await store.applyPlan(empty, planImport(empty, outline).plan);
  res.status(201).json({ syllabus: describeLibrary(await store.loadLibraryTree(library)) });
}));

router.put(`${BASE}/library/:id`, authenticate, requireAdmin, handle(async (req, res) => {
  const { _id } = await openLibrary(req.params.id);
  const fields = libraryFields(req.body);
  try {
    await LibrarySyllabus.updateOne({ _id }, { $set: { ...fields, editedAt: new Date() } });
  } catch (err) {
    throw nameTaken(err, fields.name);
  }
  if (fields.name) await MasterNode.updateMany({ syllabus: _id }, { $set: { course: fields.name } });
  res.json({ syllabus: describeLibrary(await store.loadLibraryTree(await openLibrary(_id))) });
}));

// People who already track it keep it
router.delete(`${BASE}/library/:id`, authenticate, requireAdmin, handle(async (req, res) => {
  const { _id } = await openLibrary(req.params.id);
  await LibrarySyllabus.updateOne({ _id }, { $set: { listed: false, editedAt: new Date() } });
  res.json({ deleted: true });
}));

// ==========================================
// ADD, COPY, GIVE
// ==========================================
// { libraryId } from the library, { shareId } from a link, { syllabusId } your own or your student's
const openSource = async (req) => {
  const { libraryId, shareId, syllabusId } = req.body;
  if (libraryId) return store.loadLibraryTree(await openLibrary(libraryId));
  if (shareId) return store.loadTree((await openShared(shareId)).header);
  const header = await openHeader(syllabusId);
  await accessFor(req, header.username, "view");
  return store.loadTree(header);
};

router.post(`${BASE}/add`, authenticate, handle(async (req, res) => {
  const source = await openSource(req);
  if (source.header.username === req.user.username) throw new SyllabusError("This syllabus is already yours.");
  const { result, syllabus, added } = await store.copySyllabus(source, req.user.username, { keepSubjects: req.body.subjects });
  res.status(result === "added" ? 201 : 200).json({ result, added, syllabusId: syllabus._id, name: syllabus.name });
}));

router.post(`${BASE}/give`, authenticate, handle(async (req, res) => {
  const usernames = [...new Set((Array.isArray(req.body.students) ? req.body.students : []).map(String))];
  if (!usernames.length) throw new SyllabusError("Please choose at least one student.");
  const students = await User.find({ username: { $in: usernames } }).select(PERSON_FIELDS).lean();
  if (students.length !== usernames.length || students.some((s) => !canManageStudent(req.user, s))) {
    throw new SyllabusError("You can only give a syllabus to your own students.", 403);
  }
  const source = await openSource(req);

  const results = [];
  for (const student of students) {
    if (student.username === source.header.username) continue;
    const { result, syllabus, added } = await store.copySyllabus(source, student.username, {
      keepSubjects: req.body.subjects, givenBy: req.user.username,
    });
    results.push({ username: student.username, name: fullName(student), result, added, syllabusId: syllabus._id });
    if (result === "already") continue;
    const message = result === "added"
      ? `📚 ${fullName(req.user)} gave you a syllabus: ${syllabus.name}.`
      : `📚 ${fullName(req.user)} added ${added} new ${added === 1 ? "topic" : "topics"} to your syllabus: ${syllabus.name}.`;
    sendAutoNotification(req.app, student._id, message, "syllabus", req.user.username);
  }
  res.json({ results });
}));

// ==========================================
// SHARED BY LINK (no sign-in needed to look)
// ==========================================
router.get(`${BASE}/shared/:shareId`, optionalAuth, handle(async (req, res) => {
  const { header, owner } = await openShared(req.params.shareId);
  const tree = await store.loadTree(header);
  res.json({
    syllabus: { name: header.name, by: publicName(owner), updatedAt: header.updatedAt, topics: structureOf(tree) },
    mine: req.user?.username === header.username,
  });
}));

// Links made before Dec 2026 point to a person instead of one syllabus
router.get(`${BASE}/shared-by/:username`, optionalAuth, handle(async (req, res) => {
  const owner = await User.findOne({ username: String(req.params.username) }).select(PERSON_FIELDS).lean();
  if (!owner || owner.isBanned) throw new SyllabusError("We couldn't find this person.", 404);
  const headers = await UserSyllabus.find({ username: owner.username, shared: true }).sort({ createdAt: 1 }).lean();
  const trees = await store.loadTrees(headers);
  res.json({
    by: publicName(owner),
    syllabuses: trees.map((t) => ({ shareId: t.header.shareId, name: t.header.name, subjects: countsOf(t).subjects, topics: t.nodes.length })),
  });
}));

// ==========================================
// CLASS INSIGHTS (teachers)
// ==========================================
router.get(`${BASE}/insights`, authenticate, handle(async (req, res) => {
  if (!req.user.isAdmin && !isVerifiedTeacher(req.user)) return res.json({ students: [], doubts: [] });
  res.json(await classInsights(req.user.username));
}));

// The teacher has explained these. marks: [{ syllabusId, topicId }]
router.post(`${BASE}/insights/solve`, authenticate, handle(async (req, res) => {
  const bySyllabus = new Map();
  (Array.isArray(req.body.marks) ? req.body.marks : []).forEach(({ syllabusId, topicId } = {}) => {
    const key = String(syllabusId);
    bySyllabus.set(key, [...(bySyllabus.get(key) || []), { id: topicId, hasDoubt: false }]);
  });
  const solved = new Map(); // username -> { owner, topics }
  for (const [id, updates] of bySyllabus) {
    const header = await openHeader(id);
    const { owner, access } = await accessFor(req, header.username, "solve");
    const tree = await store.loadTree(header);
    const { cleared } = await store.saveProgress(tree, updates);
    if (access.self || !cleared.length) continue;
    if (!solved.has(owner.username)) solved.set(owner.username, { owner, topics: new Set() });
    cleared.forEach((n) => solved.get(owner.username).topics.add(topicPath(tree, n)));
  }
  res.json({ solved: true });

  solved.forEach(({ owner, topics }) => {
    const what = topics.size === 1 ? `your doubt in ${[...topics][0]}` : `${topics.size} of your doubts`;
    sendAutoNotification(req.app, owner._id, `✅ ${fullName(req.user)} marked ${what} as solved.`, "syllabus", req.user.username);
  });
}));

// ==========================================
// PHOTO OF A CONTENTS PAGE -> TOPICS
// ==========================================
router.post(`${BASE}/scan`, authenticate, handle(async (req, res) => {
  res.json({ topics: await readPhotos(req.user._id, req.body.files) });
}));

module.exports = router;
