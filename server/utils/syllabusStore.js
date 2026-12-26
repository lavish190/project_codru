// ==========================================
// SYLLABUS STORE
// Reads and saves syllabuses. What a person sees is always built by utils/syllabusTree.js from
// the library syllabus + their own changes, so only the changes are ever written.
// ==========================================
const crypto = require("crypto");
const { LibrarySyllabus, MasterNode, UserSyllabus, UserNode } = require("../models/syllabusNodeSchema");
const { withKeyLock } = require("./keyLock");
const {
  LIMITS, TOO_MANY, SyllabusError, idOf, newId, cleanTitle, buildTree, toOutline, planImport,
} = require("./syllabusTree");

const isDuplicate = (err) => err?.code === 11000;
const DOUBT_ALERT_GAP = 12 * 60 * 60 * 1000;

// ==========================================
// READING
// ==========================================
const findOrCreateHeader = async (username, name) => {
  try {
    return await UserSyllabus.findOneAndUpdate(
      { username, name }, { $setOnInsert: { library: null, shared: false } }, { upsert: true, returnDocument: "after" },
    ).lean();
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    return UserSyllabus.findOne({ username, name }).lean();
  }
};

// Rows saved before syllabuses had their own record get one the first time they are read
const attachOldRows = async (usernames) => {
  const loose = await UserNode.aggregate([
    { $match: { username: { $in: usernames }, syllabus: null } },
    { $group: { _id: { username: "$username", course: "$course" } } },
    { $sort: { "_id.course": 1 } },
  ]);
  for (const { _id: { username, course = null } } of loose) {
    const header = await findOrCreateHeader(username, (course || "").trim() || "Syllabus");
    await UserNode.updateMany({ username, course, syllabus: null }, { $set: { syllabus: header._id } });
  }
};

const headersOf = async (usernames) => {
  await attachOldRows(usernames);
  return UserSyllabus.find({ username: { $in: usernames } }).sort({ createdAt: 1, _id: 1 }).lean();
};

const groupBy = (list, field) => {
  const groups = new Map();
  list.forEach((item) => {
    const key = idOf(item[field]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  return groups;
};

const loadTrees = async (headers) => {
  const libraries = [...new Set(headers.map((h) => idOf(h.library)).filter(Boolean))];
  const [rows, masters] = await Promise.all([
    headers.length ? UserNode.find({ syllabus: { $in: headers.map((h) => h._id) } }).lean() : [],
    libraries.length ? MasterNode.find({ syllabus: { $in: libraries } }).lean() : [],
  ]);
  const rowsOf = groupBy(rows, "syllabus");
  const mastersOf = groupBy(masters, "syllabus");
  return headers.map((h) => buildTree(h, mastersOf.get(idOf(h.library)), rowsOf.get(idOf(h._id))));
};

const loadTree = async (header) => (await loadTrees([header]))[0];

const treesOf = async (usernames) => loadTrees(await headersOf(usernames));

const loadLibraryTree = async (library) =>
  buildTree(library, await MasterNode.find({ syllabus: library._id }).lean(), [], true);

// ==========================================
// CHANGING TOPICS
// ==========================================
// A tick on a library topic creates its row the first time. Two at once can both try to
// create it: the second one then finds the row and updates it.
const writeRows = async (Model, ops) => {
  if (!ops.length) return;
  try {
    await Model.bulkWrite(ops, { ordered: false });
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    await Model.bulkWrite(ops, { ordered: false });
  }
};

const rowWriter = (tree) => {
  const { _id: syllabus, username, name: course } = tree.header;
  return (id, update) => {
    if (!tree.itemOf(id)?.library) return { updateOne: { filter: { _id: id, syllabus }, update } };
    const onInsert = { ...update, $setOnInsert: { username, course } };
    return { updateOne: { filter: { syllabus, masterId: id }, update: onInsert, upsert: true } };
  };
};

// The topic and everything below it
const branchIds = (tree, id) => [id, ...tree.under(id).flatMap((item) => branchIds(tree, item._id))];

const applyToPerson = async (tree, { create = [], remove = [], restore = [], order = [], rename = [] }) => {
  const { _id: syllabus, username, name: course } = tree.header;
  const row = rowWriter(tree);
  const isLibraryTopic = (id) => Boolean(tree.itemOf(id)?.library);

  if (create.length) {
    await UserNode.insertMany(create.map((n) => ({ ...n, username, course, syllabus, isCustom: true })));
  }
  await writeRows(UserNode, [
    ...order.map((o) => row(o._id, { $set: { order: o.order } })),
    ...restore.map((id) => row(id, { $set: { removed: false } })),
    ...remove.filter(isLibraryTopic).map((id) => row(id, { $set: { removed: true } })),
    ...rename.map(({ _id, title }) => {
      const item = tree.itemOf(_id);
      // Back to the library's own name: follow the library again
      return row(_id, item.library && title === item.libraryTitle ? { $unset: { title: 1 } } : { $set: { title } });
    }),
  ]);
  const own = remove.filter((id) => !isLibraryTopic(id)).flatMap((id) => branchIds(tree, id));
  if (own.length) await UserNode.deleteMany({ _id: { $in: own }, syllabus });
  await UserSyllabus.updateOne({ _id: syllabus }, { $set: { updatedAt: new Date() } });
};

const applyToLibrary = async (tree, { create = [], remove = [], restore = [], order = [], rename = [] }, byApp) => {
  const { _id: syllabus, name: course } = tree.header;
  const row = (id, set) => ({ updateOne: { filter: { _id: id, syllabus }, update: { $set: set } } });
  if (create.length) await MasterNode.insertMany(create.map((n) => ({ ...n, syllabus, course })));
  await writeRows(MasterNode, [
    ...order.map((o) => row(o._id, { order: o.order })),
    ...restore.map((id) => row(id, { archived: false })),
    ...remove.map((id) => row(id, { archived: true })),
    ...rename.map((r) => row(r._id, { title: r.title })),
  ]);
  if (!byApp) await LibrarySyllabus.updateOne({ _id: syllabus }, { $set: { editedAt: new Date() } });
};

const applyPlan = async (tree, plan, { byApp = false } = {}) => {
  if (tree.nodes.length + (plan.create?.length || 0) > LIMITS.topics) throw new SyllabusError(TOO_MANY);
  await (tree.isLibrary ? applyToLibrary(tree, plan, byApp) : applyToPerson(tree, plan));
};

const topicIn = (tree, id) => {
  const node = tree.byId.get(idOf(id));
  if (!node) throw new SyllabusError("This topic is no longer in the syllabus. Please refresh.", 404);
  return node;
};

const addTopics = async (tree, parentId, outline) => {
  const parent = parentId ? topicIn(tree, parentId) : null;
  if (parent && parent.level >= LIMITS.depth) throw new SyllabusError(`Topics can go ${LIMITS.depth} levels deep.`);
  const { plan, counts } = planImport(tree, outline, { parent });
  await applyPlan(tree, plan);
  return counts;
};

const renameTopic = async (tree, id, value) => {
  const title = cleanTitle(value);
  if (!title) throw new SyllabusError("Please type a name.");
  await applyPlan(tree, { rename: [{ _id: topicIn(tree, id)._id, title }] });
};

const removeTopic = async (tree, id) => {
  const node = topicIn(tree, id);
  await applyPlan(tree, { remove: [node._id] });
};

const restoreTopics = async (tree, ids) => {
  const wanted = Array.isArray(ids) ? new Set(ids.map(String)) : null;
  const restore = tree.removed.filter((n) => !wanted || wanted.has(idOf(n._id))).map((n) => n._id);
  await applyPlan(tree, { restore });
  return restore.length;
};

const reorderTopics = async (tree, parentId, ids) => {
  const parent = parentId ? idOf(topicIn(tree, parentId)._id) : "";
  const siblings = tree.nodes.filter((n) => idOf(n.parentId) === parent);
  const place = new Map((Array.isArray(ids) ? ids : []).map((id, i) => [String(id), i]));
  const next = [...siblings].sort((a, b) =>
    (place.get(idOf(a._id)) ?? Infinity) - (place.get(idOf(b._id)) ?? Infinity) || a.order - b.order);
  const order = next.map((n, i) => ({ _id: n._id, order: i })).filter((o) => tree.itemOf(o._id).order !== o.order);
  await applyPlan(tree, { order });
};

/**
 * Ticks and doubts. updates: [{ id, status?, hasDoubt? }]
 * Returns the topics that just got a doubt the teacher hasn't been told about lately, and the
 * topics whose doubt was cleared.
 */
const saveProgress = async (tree, updates) => {
  const now = new Date();
  const row = rowWriter(tree);
  const raised = [];
  const cleared = [];
  const ops = updates.flatMap((u) => {
    const node = tree.byId.get(String(u?.id));
    if (!node) return [];
    const done = u.status === undefined ? node.status === "completed" : u.status === "completed";
    const doubt = u.hasDoubt === undefined ? node.hasDoubt : Boolean(u.hasDoubt);
    const set = { status: done ? "completed" : "not_started", hasDoubt: doubt, lastUpdated: now };
    if (doubt && !node.hasDoubt) {
      set.doubtAt = now;
      const lastAlert = tree.itemOf(node._id).row?.doubtAlertAt;
      if (!lastAlert || now - lastAlert > DOUBT_ALERT_GAP) {
        set.doubtAlertAt = now;
        raised.push(node);
      }
    }
    if (!doubt && node.hasDoubt) cleared.push(node);
    return [row(node._id, { $set: set })];
  });
  await writeRows(UserNode, ops);
  return { saved: ops.length, raised, cleared };
};

// ==========================================
// SYLLABUSES
// ==========================================
const cleanName = (value) => {
  const name = cleanTitle(value).slice(0, 100).trim();
  if (!name) throw new SyllabusError("Please give the syllabus a name.");
  return name;
};

// One new syllabus at a time per person, so two quick taps never add the same one twice
const oneAtATime = (username, fn) => withKeyLock(`syllabus:${username}`, fn);

const newHeader = async (username, wanted, fields) => {
  const taken = await UserSyllabus.find({ username }).select("name").lean();
  if (taken.length >= LIMITS.syllabuses) throw new SyllabusError(`You can keep up to ${LIMITS.syllabuses} syllabuses.`);
  const names = new Set(taken.map((h) => h.name));
  for (let i = 1; ; i += 1) {
    const name = i === 1 ? wanted : `${wanted} (${i})`;
    if (names.has(name)) continue;
    try {
      return (await UserSyllabus.create({ ...fields, username, name })).toObject();
    } catch (err) {
      if (!isDuplicate(err)) throw err; // someone just used this name: try the next one
    }
  }
};

const createSyllabus = (username, wanted, outline = []) => oneAtATime(username, async () => {
  const name = cleanName(wanted);
  if (await UserSyllabus.exists({ username, name })) throw new SyllabusError(`There is already a syllabus called "${name}".`, 409);
  const header = await newHeader(username, name, {});
  await applyPlan(buildTree(header), planImport(buildTree(header), outline).plan);
  return header;
});

const renameSyllabus = async (header, value) => {
  const name = cleanName(value);
  try {
    await UserSyllabus.updateOne({ _id: header._id }, { $set: { name } });
  } catch (err) {
    if (isDuplicate(err)) throw new SyllabusError(`There is already a syllabus called "${name}".`, 409);
    throw err;
  }
  await UserNode.updateMany({ syllabus: header._id }, { $set: { course: name } });
};

const deleteSyllabus = async (header) => {
  await UserSyllabus.deleteOne({ _id: header._id });
  await UserNode.deleteMany({ syllabus: header._id });
};

// The account is being deleted
const deleteAllSyllabuses = async (username) => {
  await UserSyllabus.deleteMany({ username });
  await UserNode.deleteMany({ username });
};

const setSharing = async (header, shared) => {
  const shareId = header.shareId || crypto.randomBytes(9).toString("base64url");
  await UserSyllabus.updateOne({ _id: header._id }, { $set: { shared, shareId } });
  return shareId;
};

// ==========================================
// COPYING (add from the library, copy a shared one, give to a student)
// ==========================================
// A hand-made syllabus has no library behind it. The first copy freezes its topics once, and
// every copy points to that; it is made again only after the topics have changed.
const snapshotOf = async (tree) => {
  const hash = crypto.createHash("sha1").update(JSON.stringify(tree.nodes.map((n) => [n.level, n.title]))).digest("hex");
  const made = await LibrarySyllabus.findOne({ snapshotOf: tree.header._id, hash }).lean();
  if (made) {
    const { nodes } = await loadLibraryTree(made);
    return { library: made._id, idFor: new Map(tree.nodes.map((n, i) => [idOf(n._id), nodes[i]._id])) };
  }
  const library = newId();
  const idFor = new Map(tree.nodes.map((n) => [idOf(n._id), newId()]));
  await MasterNode.insertMany(tree.nodes.map((n) => ({
    _id: idFor.get(idOf(n._id)), syllabus: library, course: tree.header.name, title: n.title,
    parentId: n.parentId ? idFor.get(idOf(n.parentId)) : null, order: n.order, level: n.level,
  })));
  await LibrarySyllabus.create({ _id: library, name: tree.header.name, listed: false, snapshotOf: tree.header._id, hash });
  return { library, idFor };
};

// The rows a copy starts with: the source's changes without any ticks or doubts
const rowsForCopy = (source, keep, idFor) => {
  const rows = new Map(); // library topic id -> change
  const own = [];
  const change = (masterId, fields) => rows.set(idOf(masterId), { ...rows.get(idOf(masterId)), masterId, ...fields });
  const copyId = new Map();

  if (!source.isLibrary && !idFor) {
    source.removed.forEach((n) => change(n._id, { removed: true }));
  }
  let kept = true;
  source.nodes.forEach((n) => {
    if (!n.parentId) kept = !keep || keep.has(idOf(n._id));
    const masterId = idFor ? idFor.get(idOf(n._id)) : n._id;
    if (idFor || n.library) {
      if (!n.parentId && !kept) change(masterId, { removed: true });
      if (source.isLibrary || idFor || !kept) return;
      const { title, order } = source.itemOf(n._id).row || {};
      if (title) change(masterId, { title });
      if (order !== undefined) change(masterId, { order });
      return;
    }
    if (!kept) return;
    copyId.set(idOf(n._id), newId());
    own.push({
      _id: copyId.get(idOf(n._id)), parentId: copyId.get(idOf(n.parentId)) || n.parentId,
      title: n.title, order: source.itemOf(n._id).order, level: n.level, isCustom: true,
    });
  });
  return [...rows.values(), ...own];
};

/**
 * Gives `username` their own copy of `source` (a tree from loadTree or loadLibraryTree).
 * Someone who already has it keeps their copy and only gets what it is missing.
 *   keepSubjects: ids of the subjects to take (all when empty)
 */
const copySyllabus = (source, username, { keepSubjects, givenBy = "" } = {}) => oneAtATime(username, async () => {
  const keep = keepSubjects?.length ? new Set(keepSubjects.map(String)) : null;
  const outline = toOutline(source, keep);
  if (!outline.length) throw new SyllabusError(source.nodes.length ? "Please choose at least one subject." : "This syllabus is still empty.");

  const base = source.isLibrary ? source.header._id : source.header.library;
  const mine = (await headersOf([username])).find((h) =>
    (base && idOf(h.library) === idOf(base)) || (!source.isLibrary && idOf(h.copiedFrom?.syllabus) === idOf(source.header._id)));
  if (mine) {
    const tree = await loadTree(mine);
    const { plan, counts } = planImport(tree, outline, { keepRemoved: true });
    const added = counts.added + counts.restored;
    if (added) await applyPlan(tree, plan);
    return { result: added ? "updated" : "already", syllabus: mine, added };
  }

  const snapshot = base ? null : await snapshotOf(source);
  const header = await newHeader(username, source.header.name, {
    library: base || snapshot.library,
    givenBy,
    ...(source.isLibrary ? {} : { copiedFrom: { syllabus: source.header._id, username: source.header.username } }),
  });
  const rows = rowsForCopy(source, keep, snapshot?.idFor)
    .map((r) => ({ ...r, username, course: header.name, syllabus: header._id }));
  if (rows.length) await UserNode.insertMany(rows);
  return { result: "added", syllabus: header, added: 0 };
});

module.exports = {
  isDuplicate, headersOf, loadTrees, loadTree, treesOf, loadLibraryTree,
  applyPlan, addTopics, renameTopic, removeTopic, restoreTopics, reorderTopics, saveProgress,
  cleanName, createSyllabus, renameSyllabus, deleteSyllabus, deleteAllSyllabuses, setSharing, copySyllabus,
};
