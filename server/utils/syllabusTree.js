// ==========================================
// SYLLABUS TREE
// Puts a library syllabus and one person's changes together, counts progress, and works out
// what an import has to change. No database here: utils/syllabusStore.js reads and saves.
// ==========================================
const mongoose = require("mongoose");

const LIMITS = { topics: 5000, depth: 8, title: 300, syllabuses: 60 };
const TOO_MANY = "A syllabus can have up to 5,000 topics.";

const idOf = (v) => (v ? String(v) : "");
const newId = () => new mongoose.Types.ObjectId();
const isDone = (n) => String(n?.status || "").includes("completed");
const hasDoubt = (n) => Boolean(n?.hasDoubt) || n?.status === "completed_with_doubt";
const percent = (done, total) => (total ? Math.round((done / total) * 100) : 0);

// A mistake the person can fix; the routes send the message as it is
class SyllabusError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const cleanTitle = (value) => {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > LIMITS.title ? `${text.slice(0, LIMITS.title - 1).trimEnd()}…` : text;
};
const sameTitle = (value) => cleanTitle(value).toLowerCase();

/**
 * header: a UserSyllabus, or the LibrarySyllabus itself with isLibrary
 * libraryNodes: the MasterNodes of the library syllabus it comes from
 * rows: the person's UserNodes for this syllabus
 */
const buildTree = (header, libraryNodes = [], rows = [], isLibrary = false) => {
  const changes = new Map();
  const own = [];
  rows.forEach((r) => (r.masterId ? changes.set(idOf(r.masterId), r) : own.push(r)));
  const known = new Set([...libraryNodes, ...own].map((n) => idOf(n._id)));

  const items = new Map();
  const kids = new Map(); // parent id ("" = top level) -> items
  const put = (item) => {
    // A topic whose parent no longer exists is shown at the top instead of getting lost
    const parent = known.has(idOf(item.parentId)) ? idOf(item.parentId) : "";
    items.set(idOf(item._id), item);
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(item);
  };

  libraryNodes.forEach((n) => {
    const row = changes.get(idOf(n._id));
    put({
      _id: n._id, parentId: n.parentId, library: true, row,
      title: row?.title || n.title, libraryTitle: n.title,
      order: row?.order ?? n.order ?? 0,
      // In the library itself a deleted topic can be brought back, like one a person took out
      removed: Boolean(isLibrary ? n.archived : row?.removed),
      gone: !isLibrary && Boolean(n.archived),
    });
  });
  own.forEach((r) => put({ _id: r._id, parentId: r.parentId, library: false, row: r, title: r.title, order: r.order ?? 0 }));
  kids.forEach((list) => list.sort((a, b) =>
    a.order - b.order || Number(b.library) - Number(a.library) || idOf(a._id).localeCompare(idOf(b._id))));

  // Everything under a topic that was deleted from the library is gone with it
  const markGone = (parent) => (kids.get(idOf(parent._id)) || []).forEach((item) => {
    if (!item.library) return;
    item.gone = item.gone || parent.gone;
    markGone(item);
  });
  (kids.get("") || []).forEach(markGone);

  const nodes = [];
  const removed = [];
  const walk = (parent, level, path) => {
    let order = 0;
    (kids.get(parent) || []).forEach((item) => {
      if (item.removed) {
        if (!item.gone) removed.push({ _id: item._id, title: item.title, path: path.join(" › "), level });
        return;
      }
      const row = item.row;
      const at = nodes.length;
      const node = {
        _id: item._id,
        course: header.name,
        title: item.title,
        parentId: parent ? items.get(parent)._id : null,
        order,
        level,
        status: isDone(row) ? "completed" : "not_started",
        hasDoubt: hasDoubt(row),
        isCustom: !item.library && Boolean(row?.isCustom),
        library: item.library,
      };
      if (item.library && item.title !== item.libraryTitle) node.libraryTitle = item.libraryTitle;
      if (row?.lastUpdated) node.lastUpdated = row.lastUpdated;
      if (node.hasDoubt && row?.doubtAt) node.doubtAt = row.doubtAt;
      nodes.push(node);
      walk(idOf(item._id), level + 1, [...path, item.title]);

      // Deleted from the library: stays only for people who ticked it, renamed it or added to it
      const used = node.status === "completed" || node.hasDoubt || node.libraryTitle || nodes.length > at + 1;
      if (item.gone && !used) nodes.pop();
      else order += 1;
    });
  };
  walk("", 1, []);

  const byId = new Map(nodes.map((n) => [idOf(n._id), n]));
  return {
    header,
    isLibrary,
    nodes,
    removed,
    byId,
    itemOf: (id) => items.get(idOf(id)),
    // Everything directly under a topic, including library topics that were taken out
    under: (id) => (kids.get(idOf(id)) || []).filter((item) => !item.gone || byId.has(idOf(item._id))),
  };
};

// ==========================================
// PROGRESS
// Every row counts once (subject, chapter and topic), so the tracker, the Overview card and the
// parent's page always show the same %.
// ==========================================
const summarise = (tree) => {
  const subjects = [];
  const doubts = [];
  let completed = 0;
  let lastActivity = null;
  let subject = null;

  tree.nodes.forEach((n) => {
    if (!n.parentId) {
      subject = { _id: n._id, title: n.title, total: 0, completed: 0, doubts: 0 };
      subjects.push(subject);
    }
    subject.total += 1;
    if (n.status === "completed") {
      subject.completed += 1;
      completed += 1;
    }
    if (n.hasDoubt) {
      subject.doubts += 1;
      const parent = tree.byId.get(idOf(n.parentId));
      doubts.push({ _id: n._id, title: n.title, subject: subject.title, chapter: parent && parent.parentId ? parent.title : "" });
    }
    if (n.lastUpdated && (!lastActivity || n.lastUpdated > lastActivity)) lastActivity = n.lastUpdated;
  });

  return {
    _id: tree.header._id,
    course: tree.header.name,
    total: tree.nodes.length,
    completed,
    percent: percent(completed, tree.nodes.length),
    subjects: subjects.map((s) => ({ ...s, percent: percent(s.completed, s.total) })),
    openDoubts: doubts.length,
    doubts: doubts.slice(0, 30),
    lastActivity,
  };
};

// The syllabus used last comes first, then the one with the most done, then the biggest
const summariseAll = (trees) => trees.map(summarise).sort((a, b) =>
  (b.lastActivity || 0) - (a.lastActivity || 0) || b.completed - a.completed || b.total - a.total);

// ==========================================
// OUTLINES: [{ title, children: [...] }], used to import, copy and compare syllabuses
// ==========================================
const toOutline = (tree, keepSubjects) => {
  const top = [];
  const byId = new Map();
  tree.nodes.forEach((n) => {
    const item = { title: n.title, children: [], libraryId: n.library ? idOf(n._id) : undefined };
    if (!n.parentId) {
      if (keepSubjects && !keepSubjects.has(idOf(n._id))) return;
      top.push(item);
    } else {
      const parent = byId.get(idOf(n.parentId));
      if (!parent) return;
      parent.children.push(item);
    }
    byId.set(idOf(n._id), item);
  });
  return top;
};

// Tidies an outline sent by the app: drops empty titles, stops at the deepest level we keep
const readOutline = (input) => {
  let count = 0;
  const read = (list, level) => {
    if (!Array.isArray(list)) return [];
    return list.flatMap((raw) => {
      const title = cleanTitle(typeof raw === "string" ? raw : raw?.title);
      const children = typeof raw === "string" ? [] : raw?.children;
      if (!title) return read(children, level);
      count += 1;
      if (count > LIMITS.topics) throw new SyllabusError(TOO_MANY);
      if (level === LIMITS.depth) return [{ title, children: [] }, ...read(children, level)];
      return [{ title, children: read(children, level + 1) }];
    });
  };
  return { outline: read(input, 1), count };
};

/**
 * Works out how to bring an outline into a syllabus, at the top or under one topic. Topics that
 * are already there (same library topic, or same name under the same parent) keep their ticks.
 *   mode "add":   new topics are added, nothing is taken away
 *   mode "match": the syllabus ends up exactly like the outline, in its order
 * keepRemoved: chapters and topics that were taken out stay out (whole subjects come back)
 */
const planImport = (tree, outline, { mode = "add", keepRemoved = false, parent = null } = {}) => {
  const plan = { create: [], remove: [], restore: [], order: [] };
  const counts = { added: 0, restored: 0, removed: 0, kept: 0 };
  const sizeOf = (id) => 1 + tree.under(id).filter((i) => !i.removed).reduce((sum, i) => sum + sizeOf(i._id), 0);

  const visit = (parentId, level, wanted, isNew) => {
    const existing = isNew ? [] : tree.under(parentId);
    const free = new Map();
    existing.forEach((item) => {
      const names = new Set([sameTitle(item.title), sameTitle(item.libraryTitle || item.title)]);
      names.forEach((name) => {
        if (!free.has(name)) free.set(name, []);
        free.get(name).push(item);
      });
    });
    const byLibraryId = new Map(existing.filter((item) => item.library).map((item) => [idOf(item._id), item]));
    const used = new Set();
    const take = (want) => {
      const same = want.libraryId && byLibraryId.get(want.libraryId);
      if (same && !used.has(same)) return same;
      const found = (free.get(sameTitle(want.title)) || []).filter((item) => !used.has(item));
      return found.find((item) => !item.removed) || found[0];
    };

    let last = existing.reduce((max, item) => Math.max(max, item.order), -1);
    const sequence = [];
    wanted.forEach((want) => {
      const item = take(want);
      if (item) {
        used.add(item);
        if (item.removed && keepRemoved && level > 1) return;
        if (item.removed) {
          plan.restore.push(item._id);
          counts.restored += 1;
        } else {
          counts.kept += 1;
        }
        sequence.push(item);
        visit(item._id, level + 1, want.children, false);
        return;
      }
      last += 1;
      const node = { _id: newId(), parentId: parentId || null, title: want.title, level, order: last };
      plan.create.push(node);
      counts.added += 1;
      sequence.push(node);
      visit(node._id, level + 1, want.children, true);
    });

    if (mode !== "match" || isNew) return;
    existing.filter((item) => !used.has(item) && !item.removed).forEach((item) => {
      plan.remove.push(item._id);
      counts.removed += sizeOf(item._id);
    });
    const outOfOrder = sequence.some((item, i) => i > 0 && item.order <= sequence[i - 1].order);
    if (outOfOrder) {
      sequence.forEach((item, i) => {
        if (item.order === i) return;
        if (plan.create.includes(item)) item.order = i;
        else plan.order.push({ _id: item._id, order: i });
      });
    }
  };
  visit(parent?._id || null, (parent?.level || 0) + 1, outline, false);
  return { plan, counts };
};

module.exports = {
  LIMITS, TOO_MANY, SyllabusError, idOf, newId, cleanTitle, percent,
  buildTree, summarise, summariseAll, toOutline, readOutline, planImport,
};
