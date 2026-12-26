// ==========================================
// CLASS INSIGHTS
// A teacher's students with their progress, and the doubts they share. The same topic in two
// students' syllabuses (or in two syllabuses of one student) is one doubt here, so the teacher
// can take one class for everybody who is stuck on it.
// ==========================================
const User = require("../models/userSchema");
const { headersOf, loadTrees } = require("./syllabusStore");
const { idOf, percent, summarise } = require("./syllabusTree");

const ROSTER_FIELDS = "name username photo";

// Same roster as the My Students page
const rosterOf = (teacherUsername) => User.find({
  $or: [{ role: "Student" }, { role: "student" }, { Role: "Student" }, { Role: "student" }],
  assignedTeacher: teacherUsername,
}).select(ROSTER_FIELDS).sort({ name: 1 }).lean();

const classInsights = async (teacherUsername) => {
  const roster = await rosterOf(teacherUsername);
  const trees = await loadTrees(await headersOf(roster.map((s) => s.username)));
  const topics = new Map();

  const students = roster.map((s) => {
    const card = { username: s.username, name: s.name || s.username, photo: s.photo || "" };
    const syllabuses = trees.filter((t) => t.header.username === s.username).map((tree) => {
      tree.nodes.filter((n) => n.hasDoubt).forEach((n) => {
        const path = [];
        for (let cur = n; cur; cur = tree.byId.get(idOf(cur.parentId))) path.unshift(cur);
        const key = path.map((p) => (p.libraryTitle || p.title).toLowerCase()).join(" › ");
        if (!topics.has(key)) {
          topics.set(key, {
            key, title: n.title,
            subject: path.length > 1 ? path[0].title : "",
            chapter: path.length > 2 ? path[path.length - 2].title : "",
            students: new Map(),
          });
        }
        const found = topics.get(key).students;
        if (!found.has(s.username)) found.set(s.username, { ...card, since: null, marks: [] });
        const entry = found.get(s.username);
        entry.marks.push({ syllabusId: tree.header._id, topicId: n._id });
        if (n.doubtAt && (!entry.since || n.doubtAt < entry.since)) entry.since = n.doubtAt;
      });
      const { subjects, doubts, course, ...counts } = summarise(tree);
      return { ...counts, name: tree.header.name, library: tree.header.library, copiedFrom: tree.header.copiedFrom?.syllabus || null };
    });
    const total = syllabuses.reduce((sum, x) => sum + x.total, 0);
    const completed = syllabuses.reduce((sum, x) => sum + x.completed, 0);
    return {
      ...card, syllabuses, total, completed, percent: percent(completed, total),
      openDoubts: syllabuses.reduce((sum, x) => sum + x.openDoubts, 0),
      lastActivity: syllabuses.reduce((last, x) => (x.lastActivity > last ? x.lastActivity : last), null),
    };
  });

  const doubts = [...topics.values()]
    .map((t) => ({ ...t, count: t.students.size, students: [...t.students.values()] }))
    .sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject) || a.title.localeCompare(b.title));
  return { students, doubts };
};

module.exports = { classInsights };
