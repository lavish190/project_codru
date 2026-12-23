// ==========================================
// SYLLABUS TRACKER SUMMARY
// Turns a student's Syllabus Tracker nodes (UserNode) into progress per course and subject,
// plus their open doubts. Counts the same way as SyllabusTracker.tsx (every node counts once,
// a status that includes "completed" is done), so the Overview card, the parent's page and
// the tracker itself always show the same %.
// ==========================================

const isDone = (n) => String(n.status || "").includes("completed");
const hasDoubt = (n) => Boolean(n.hasDoubt) || n.status === "completed_with_doubt";
const pct = (done, total) => (total ? Math.round((done / total) * 100) : 0);

const summariseSyllabus = (nodes) => {
  const byCourse = new Map();
  for (const n of nodes) {
    if (!byCourse.has(n.course)) byCourse.set(n.course, []);
    byCourse.get(n.course).push(n);
  }

  return [...byCourse.entries()].map(([course, list]) => {
    const byId = new Map(list.map((n) => [String(n._id), n]));
    // Walk up to the top node (the subject) of each node
    const subjectOf = (n) => {
      let cur = n;
      for (let i = 0; i < 20 && cur.parentId && byId.has(String(cur.parentId)); i++) cur = byId.get(String(cur.parentId));
      return cur;
    };
    const subjects = new Map();
    const doubts = [];
    let completed = 0;
    for (const n of list) {
      const top = subjectOf(n);
      const key = String(top._id);
      if (!subjects.has(key)) subjects.set(key, { title: top.title, order: top.order || 0, total: 0, completed: 0, doubts: 0 });
      const s = subjects.get(key);
      s.total += 1;
      if (isDone(n)) {
        s.completed += 1;
        completed += 1;
      }
      if (hasDoubt(n)) {
        s.doubts += 1;
        const parent = n.parentId ? byId.get(String(n.parentId)) : null;
        doubts.push({ title: n.title, subject: top.title, chapter: parent && String(parent._id) !== key ? parent.title : "" });
      }
    }
    return {
      course,
      total: list.length,
      completed,
      percent: pct(completed, list.length),
      subjects: [...subjects.values()]
        .sort((a, b) => a.order - b.order)
        .map(({ order, ...s }) => ({ ...s, percent: pct(s.completed, s.total) })),
      doubts: doubts.slice(0, 30),
    };
  })
    // The course with the most done first (nodes carry no dates), then the biggest
    .sort((a, b) => b.completed - a.completed || b.total - a.total);
};

const SUMMARY_FIELDS = "course title parentId level order status hasDoubt";

module.exports = { summariseSyllabus, SUMMARY_FIELDS };
