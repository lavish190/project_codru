// ==========================================
// SYLLABUS ROUTES FOR OLD APP VERSIONS
// An app that was already open when the new Syllabus Tracker went live (Dec 2026) calls these
// until it reloads. Same data and same permissions as router/syllabusRoutes.js.
// Nothing in the current app uses them, so this file can be deleted from March 2027.
// ==========================================
const express = require("express");
const authenticate = require("../middleware/authenticate");
const syllabusAccess = require("../middleware/syllabusAccess");
const User = require("../models/userSchema");
const { LibrarySyllabus } = require("../models/syllabusNodeSchema");
const store = require("../utils/syllabusStore");
const { SyllabusError, idOf, cleanTitle } = require("../utils/syllabusTree");

const router = express.Router();
const BASE = "/dashboard/tracker";

const handle = (need, fn) => [authenticate, async (req, res) => {
  try {
    const username = String(req.body?.username || req.query.username || req.user.username);
    const owner = username === req.user.username ? req.user : await User.findOne({ username }).lean();
    if (!owner) return res.status(404).json({ error: "User not found" });
    const access = await syllabusAccess(req.user, owner);
    if (!access[need]) return res.status(403).json({ error: "You can only open your own syllabus and your students'." });
    await fn(req, res, owner);
  } catch (err) {
    if (err instanceof SyllabusError) return res.status(err.status).json({ error: err.message });
    console.error(`[Syllabus] ${req.method} ${req.path} failed:`, err);
    res.status(500).json({ error: "Server Error" });
  }
}];

const byLevel = (nodes) => [...nodes].sort((a, b) => a.level - b.level || a.order - b.order);
const libraryNamed = async (name) => {
  const library = await LibrarySyllabus.findOne({ name: String(name), listed: true }).lean();
  if (!library) throw new SyllabusError("Course not found in master database.", 404);
  return store.loadLibraryTree(library);
};
const treeWith = async (owner, nodeId) => {
  const tree = (await store.treesOf([owner.username])).find((t) => t.byId.has(String(nodeId)));
  if (!tree) throw new SyllabusError("Node not found", 404);
  return tree;
};

router.get(`${BASE}/courses`, handle("view", async (req, res, owner) => {
  res.json((await store.headersOf([owner.username])).map((h) => h.name));
}));

router.get(`${BASE}/nodes`, handle("view", async (req, res, owner) => {
  const trees = await store.treesOf([owner.username]);
  const nodes = trees.filter((t) => !req.query.course || t.header.name === req.query.course).flatMap((t) => t.nodes);
  res.json(byLevel(nodes));
}));

router.put(`${BASE}/progress`, handle("tick", async (req, res, owner) => {
  const { nodeId, status, hasDoubt } = req.body;
  const tree = await treeWith(owner, nodeId);
  await store.saveProgress(tree, [{ id: nodeId, status, hasDoubt }]);
  res.json({ message: "Progress updated" });
}));

router.post(`${BASE}/nodes`, handle("edit", async (req, res, owner) => {
  const { parentId, course } = req.body;
  const title = cleanTitle(req.body.title);
  if (!title || !course) throw new SyllabusError("Title and Course are required");
  const name = store.cleanName(course);
  const header = (await store.headersOf([owner.username])).find((h) => h.name === name) || await store.createSyllabus(owner.username, name);
  await store.addTopics(await store.loadTree(header), parentId, [{ title, children: [] }]);
  const { nodes } = await store.loadTree(header);
  res.status(201).json(nodes.findLast((n) => n.title.toLowerCase() === title.toLowerCase() && idOf(n.parentId) === idOf(parentId)));
}));

router.put(`${BASE}/nodes/:id`, handle("edit", async (req, res, owner) => {
  await store.renameTopic(await treeWith(owner, req.params.id), req.params.id, req.body.title);
  res.json({ message: "Node renamed successfully" });
}));

router.delete(`${BASE}/nodes/:id`, handle("edit", async (req, res, owner) => {
  await store.removeTopic(await treeWith(owner, req.params.id), req.params.id);
  res.json({ message: "Deleted successfully" });
}));

router.get(`${BASE}/available-courses`, handle("view", async (req, res) => {
  res.json((await LibrarySyllabus.find({ listed: true }).sort({ order: 1, name: 1 }).select("name").lean()).map((l) => l.name));
}));

router.get(`${BASE}/blueprint`, handle("view", async (req, res) => {
  res.json(byLevel((await libraryNamed(req.query.course)).nodes));
}));

router.post(`${BASE}/subscribe`, handle("edit", async (req, res, owner) => {
  const { result } = await store.copySyllabus(await libraryNamed(req.body.courseName), owner.username);
  if (result === "already") return res.status(400).json({ error: "Already subscribed to this course." });
  res.status(201).json({ message: `Successfully subscribed to ${req.body.courseName}` });
}));

router.delete(`${BASE}/courses/:courseName`, handle("edit", async (req, res, owner) => {
  const header = (await store.headersOf([owner.username])).find((h) => h.name === req.params.courseName);
  if (!header) throw new SyllabusError("Course not found in tracker", 404);
  await store.deleteSyllabus(header);
  res.json({ message: `Successfully unsubscribed from ${header.name}.` });
}));

router.post(`${BASE}/clone-path`, handle("view", async (req, res) => {
  const { sourceUsername, courseName } = req.body;
  const wanted = req.body.targetUsernames || [req.body.targetUsername];
  const people = await User.find({ username: { $in: [sourceUsername, ...wanted].map(String) } }).lean();
  const personOf = new Map(people.map((p) => [p.username, p]));
  const source = personOf.get(String(sourceUsername));
  const targets = wanted.map((u) => personOf.get(String(u)));
  if (!source || !targets.length || targets.some((t) => !t)) throw new SyllabusError("User not found", 404);
  for (const target of targets) {
    if (!(await syllabusAccess(req.user, target)).edit) throw new SyllabusError("You can only give a syllabus to your own students.", 403);
  }
  const open = (await syllabusAccess(req.user, source)).view;
  const headers = (await store.headersOf([source.username]))
    .filter((h) => (open || h.shared) && (!courseName || courseName === "ALL" || h.name === courseName));
  if (!headers.length) throw new SyllabusError("No syllabus data found to copy.", 404);
  for (const tree of await store.loadTrees(headers)) {
    for (const target of targets) {
      if (target.username === source.username) continue;
      await store.copySyllabus(tree, target.username, { givenBy: target.username === req.user.username ? "" : req.user.username });
    }
  }
  res.status(201).json({ message: `Successfully copied to ${targets.length} users!` });
}));

module.exports = router;
