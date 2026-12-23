// ==========================================
// PARENT: MY CHILD'S PROGRESS
// A parent sees their child's syllabus, doubts, skill courses, report and classes.
// The child is linked ONLY through the admission (stage5_Confirmation.studentUser).
// A parent with no linked child gets { linked: false } and the app shows no page at all.
// ==========================================
const express = require("express");
const router = express.Router();
const authenticate = require("../middleware/authenticate");
const User = require("../models/userSchema");
const Admission = require("../models/Admission");
const Event = require("../models/eventSchema");
const CourseEnrollment = require("../models/courseEnrollmentSchema");
const ConnectionRequest = require("../models/connectionRequestSchema");
const { UserNode } = require("../models/syllabusNodeSchema");
const { summariseSyllabus, SUMMARY_FIELDS } = require("../utils/syllabusSummary");

const firstName = (name, fallback) => String(name || fallback || "").trim().split(/\s+/)[0] || fallback;

// The child linked to this parent's admission, or null
const findLinkedChild = async (parentId) => {
  const admission = await Admission.findOne({
    parent: parentId,
    "stage5_Confirmation.studentUser": { $ne: null },
  })
    .select("stage5_Confirmation.studentUser stage4_ClassesBegin.scheduledClasses admissionStage")
    .lean();
  const childId = admission?.stage5_Confirmation?.studentUser;
  if (!childId) return null;
  const child = await User.findById(childId)
    .select("name username photo classSemester schoolCollege assignedTeacher tasks")
    .lean();
  return child ? { admission, child } : null;
};

// Small check for the sidebar: is there a child to show?
router.get("/api/parent/my-child", authenticate, async (req, res) => {
  try {
    const found = await findLinkedChild(req.user._id);
    if (!found) return res.json({ linked: false });
    const { child } = found;
    res.json({
      linked: true,
      child: { name: child.name, firstName: firstName(child.name, child.username), username: child.username, photo: child.photo || "" },
    });
  } catch (err) {
    console.error("[ParentChild] my-child failed:", err.message);
    res.json({ linked: false });
  }
});

router.get("/api/parent/child-progress", authenticate, async (req, res) => {
  try {
    const found = await findLinkedChild(req.user._id);
    if (!found) return res.status(404).json({ linked: false });
    const { admission, child } = found;
    const now = new Date();

    const [teacher, nodes, enrollments, upcoming, pastCount] = await Promise.all([
      child.assignedTeacher
        ? User.findOne({ username: child.assignedTeacher }).select("name username photo").lean()
        : null,
      UserNode.find({ username: child.username }).select(SUMMARY_FIELDS).lean(),
      CourseEnrollment.find({ studentId: child._id }).populate({ path: "teacherId", model: User, select: "name username" }).sort({ updatedAt: -1 }).lean(),
      // Classes are events the child is invited to (the teacher creates them)
      Event.find({ guests: child.username, date: { $gte: new Date(now.getTime() - 2 * 60 * 60 * 1000) } })
        .select("title date type meetLink").sort({ date: 1 }).limit(5).lean(),
      Event.countDocuments({ guests: child.username, date: { $lt: now } }),
    ]);

    // The parent's chat with the teacher (made when the class schedule is set up)
    const chat = teacher
      ? await ConnectionRequest.findOne({
          status: "accepted",
          $or: [{ sender: req.user._id, receiver: teacher._id }, { sender: teacher._id, receiver: req.user._id }],
        }).select("_id").lean()
      : null;

    const classes = admission.stage4_ClassesBegin?.scheduledClasses || [];
    const report = [...(child.tasks || [])]
      .sort((a, b) => (Number(b.week) || 0) - (Number(a.week) || 0))
      .slice(0, 6)
      .map((t) => ({ week: t.week, problem: t.question || "", solution: t.answer || "", link: t.link || "" }));

    res.json({
      linked: true,
      child: {
        name: child.name,
        firstName: firstName(child.name, child.username),
        username: child.username,
        photo: child.photo || "",
        classSemester: child.classSemester || "",
        schoolCollege: child.schoolCollege || "",
      },
      teacher: teacher ? { name: teacher.name, username: teacher.username, photo: teacher.photo || "", chatId: chat ? String(chat._id) : null } : null,
      syllabus: summariseSyllabus(nodes),
      courses: enrollments.map((c) => ({
        _id: c._id,
        courseName: c.courseName,
        level: c.level,
        projectName: c.projectName,
        milestone: c.currentMilestone,
        mentorNote: c.mentorNote,
        status: c.status,
        mentor: c.teacherId ? c.teacherId.name || c.teacherId.username : "",
        portfolioCount: (c.portfolio || []).length,
      })),
      report: { total: (child.tasks || []).length, latest: report },
      classes: {
        upcoming: upcoming.map((e) => ({ _id: e._id, title: e.title, date: e.date, type: e.type, meetLink: e.meetLink || "" })),
        attended: pastCount,
        induction: classes.length
          ? { total: classes.length, completed: classes.filter((c) => c.status === "completed").length }
          : null,
      },
    });
  } catch (err) {
    console.error("[ParentChild] progress failed:", err);
    res.status(500).json({ error: "Could not load your child's progress." });
  }
});

module.exports = router;
