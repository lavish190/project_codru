// Demo data for showing families how the app works. It fills 3 test accounts (a student,
// their teacher and their parent) and links them the way a real family is linked:
//   - teacher: the student is on their roster (My Students), 4 tasks, a parent chat
//   - student: Class 7 NIOS route syllabus with ticks and doubts, 4 skill courses with
//     projects, a 6-problem report (Planetary Path), 10 induction classes in the calendar
//   - parent: admission at stage 6 with the student linked, the same classes, the chat
//   - the teacher is marked a verified teacher and the parent a verified parent
//   - all three follow each other and have a few alerts in the bell
//   - each gets a tidy Overview (Command Center) layout: widgets sized and ordered for that role
//   - all three are marked test accounts (isTestAccount): the Admissions Desk, CRM task
//     board, student lists, search, the feed and the website leave them and their data out
//
//   docker exec -it devsync-backend node scripts/seedDemoAccounts.js --dry-run
//   docker exec -it devsync-backend node scripts/seedDemoAccounts.js
//   docker exec -it devsync-backend node scripts/seedDemoAccounts.js --remove
// Other accounts: --student <username> --teacher <username> --parent <username>
// If the dry run says the parent already has an admission or a chat with the teacher, those
// are left alone. Add --replace to delete them and use the demo copy instead.
//
// Running it again swaps the old demo data for a fresh copy, so class dates stay current
// (run it the day before a demo). --remove takes all of it out and puts back the profile
// fields it changed. Data the accounts already had is never deleted or edited, apart from
// the role and profile fields listed in the dry run.
// Nothing is sent: no emails, WhatsApp, device notifications or Google Calendar invites.
// It adds no posts (they would show in everyone's feed) and no payments.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const moment = require("moment-timezone");
const User = require("../models/userSchema");
const Event = require("../models/eventSchema");
const Task = require("../models/Task");
const ConnectionRequest = require("../models/connectionRequestSchema");
const CourseEnrollment = require("../models/courseEnrollmentSchema");
const Admission = require("../models/Admission");
const Assessment = require("../models/Assessment");
const { UserSyllabus, UserNode } = require("../models/syllabusNodeSchema");
const { deleteSyllabus } = require("../utils/syllabusStore");

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const REMOVE = args.includes("--remove");
// Swap an admission or chat these test accounts already have for the demo copy (deletes it)
const REPLACE = args.includes("--replace");
const argValue = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const USERNAMES = {
  student: argValue("student", "ited"),
  teacher: argValue("teacher", "nbha"),
  parent: argValue("parent", "xu73"),
};

const TZ = "Asia/Kolkata";
const COURSE = "Class 7 (NCERT)"; // the Syllabus Tracker tab
const MEET = "https://meet.google.com"; // the app's normal "no Meet link yet" fallback
const MANIFEST_ID = "demo-accounts";
const manifests = () => mongoose.connection.collection("demo_seed_runs");

// Profile fields this script may change; their old values are kept for --remove
const TRACKED_FIELDS = [
  "role", "isVerifiedStaff", "staffApprovalRequested", "isVerifiedParent", "parentVerificationRequested",
  "assignedTeacher", "classSemester", "schoolCollege", "subjects", "qualifications", "isTestAccount",
  "dashboardLayout",
];

// Overview (Command Center) layout per account: w = width (1 = a third, 2 = two thirds, 3 = full),
// h = height (sm 300px, md 450px). Each row adds up to 3, with the same height in a row.
const OVERVIEW_LAYOUTS = {
  student: [
    { id: "syllabus", w: 2, h: "sm" }, { id: "classes", w: 1, h: "sm" },
    { id: "courses", w: 2, h: "md" }, { id: "last_planet", w: 1, h: "md" },
    { id: "feed", w: 3, h: "sm" },
  ],
  teacher: [
    { id: "tasks", w: 2, h: "md" }, { id: "classes", w: 1, h: "md" },
    { id: "syllabus", w: 2, h: "md" }, { id: "student_roster", w: 1, h: "md" },
    { id: "courses", w: 2, h: "md" }, { id: "feed", w: 1, h: "md" },
  ],
  parent: [
    { id: "syllabus", w: 2, h: "sm" }, { id: "classes", w: 1, h: "sm" },
    { id: "feed", w: 2, h: "sm" }, { id: "support_circle", w: 1, h: "sm" },
  ],
};
const layoutKey = (layout) => JSON.stringify((layout || []).map(({ id, w, h }) => ({ id, w, h })));

const firstName = (user) => String(user.name || user.username).trim().split(/\s+/)[0];
const maskEmail = (email = "") => email.replace(/^(.).*?(.)?@/, (m, a, b) => `${a}***${b || ""}@`);
const at = (day, hhmm) => moment.tz(`${day.format("YYYY-MM-DD")} ${hhmm}`, "YYYY-MM-DD HH:mm", TZ).toDate();
const daysAgo = (n, hhmm = "10:00") => at(moment.tz(TZ).startOf("day").subtract(n, "days"), hhmm);
// Weekdays, skipping the national holidays that fall on a fixed date
const HOLIDAYS = ["01-26", "08-15", "10-02", "12-25"];
const isWeekday = (day) => day.isoWeekday() <= 5 && !HOLIDAYS.includes(day.format("MM-DD"));
// Same wording as the real chat alert (POST /expert-connect/message)
const newMessageAlert = (name, text) => `💬 New message from ${name}: "${text.substring(0, 30)}${text.length > 30 ? "..." : ""}"`;

// ---------------------------------------------------------------------------------------
// The demo content
// ---------------------------------------------------------------------------------------

// Real chapter names from the website's Class 7 NIOS route page (NCERT books, 2026).
// status: done = ticked, doubt = the student marked a doubt
const SYLLABUS = [
  { title: "Mathematics (Ganita Prakash)", chapters: [
    { title: "Large Numbers Around Us", done: true, topics: [
      { title: "Lakhs and crores: reading and writing", done: true },
      { title: "Estimating large numbers", done: true },
    ] },
    { title: "Arithmetic Expressions", done: true, topics: [
      { title: "Writing an expression for a situation", done: true },
      { title: "Brackets and the order of operations", done: true },
    ] },
    { title: "A Peek Beyond the Point", done: true, topics: [
      { title: "Tenths and hundredths", done: true },
      { title: "Decimals on a number line", done: true },
      { title: "Comparing decimals", done: true },
    ] },
    { title: "Expressions using Letter-Numbers", topics: [
      { title: "Letters for unknown numbers", done: true },
      { title: "Simplifying expressions", doubt: true },
      { title: "Patterns as formulas" },
    ] },
    { title: "Parallel and Intersecting Lines" },
    { title: "Number Play" },
    { title: "A Tale of Three Intersecting Lines" },
    { title: "Working with Fractions" },
  ] },
  { title: "Science (Curiosity)", chapters: [
    { title: "The Ever-Evolving World of Science", done: true },
    { title: "Exploring Substances: Acidic, Basic, and Neutral", done: true, topics: [
      { title: "Natural indicators: turmeric, litmus and hibiscus", done: true },
      { title: "Neutralisation in daily life", done: true },
    ] },
    { title: "Electricity: Circuits and their Components", done: true, topics: [
      { title: "Electric cells and batteries", done: true },
      { title: "Switches and circuit diagrams", done: true },
      { title: "Conductors and insulators", done: true },
    ] },
    { title: "The World of Metals and Non-metals", topics: [
      { title: "Properties of metals", done: true },
      { title: "Why metals ring when struck", doubt: true },
      { title: "Metals and non-metals around us" },
    ] },
    { title: "Changes Around Us: Physical and Chemical" },
    { title: "Adolescence: A Stage of Growth and Change" },
    { title: "Heat Transfer in Nature" },
    { title: "Measurement of Time and Motion" },
    { title: "Life Processes in Animals" },
    { title: "Life Processes in Plants" },
    { title: "Light: Shadows and Reflections" },
    { title: "Earth, Moon, and the Sun" },
  ] },
  { title: "English (Poorvi)", chapters: [
    { title: "The Day the River Spoke", done: true },
    { title: "Try Again", done: true },
    { title: "Three Days to See", done: true, doubt: true },
    { title: "Animals, Birds, and Dr. Dolittle" },
    { title: "A Funny Man" },
    { title: "Say the Right Thing" },
    { title: "My Brother's Great Invention" },
    { title: "Paper Boats" },
  ] },
  { title: "Social Science (Exploring Society)", chapters: [
    { title: "Geographical Diversity of India", done: true },
    { title: "Understanding the Weather", topics: [
      { title: "Weather and climate", done: true },
      { title: "Reading a weather map", doubt: true },
    ] },
    { title: "Climates of India" },
    { title: "New Beginnings: Cities and States" },
    { title: "The Rise of Empires" },
    { title: "From Barter to Money" },
  ] },
];

// Planetary Path report: one "planet" per problem the child faced and how it was solved
const REPORT = (kid) => [
  { question: "Could not tell when to add and when to multiply in word problems.",
    answer: `${kid} now draws the situation first, then writes the expression. Solved 8 of 10 word problems alone this week.` },
  { question: "Mixed up acids and bases, and learning the list by heart did not help.",
    answer: `Made a turmeric indicator at home and tested lemon juice, soap and baking soda. ${kid} can now explain why soap turns turmeric red.`,
    link: "https://curiousteamlearning.com/syllabus/nios/class-7" },
  { question: "Lost the thread in long English chapters and stopped reading halfway.",
    answer: "Reads aloud for 10 minutes and sums up each page in one line. Finished \"Three Days to See\" and wrote a short letter about it." },
  { question: "Froze when a question looked new, even when the idea was known.",
    answer: "Practised three steps in the sit-with-self sessions: what do I know, what is asked, what can I try first. Now attempts every question before asking." },
  { question: "Placed decimals wrongly when comparing numbers like 2.5 and 2.05.",
    answer: "Used a number line and money (₹2.50 and ₹2.05). Compared 20 pairs without a mistake." },
  { question: "Connected the bulb, cell and switch but the bulb would not glow.",
    answer: `Traced the circuit with a finger and found the open end. ${kid} drew the circuit diagram and fixed it alone.` },
];

const COURSES = [
  { courseName: "Robotics", level: "Level 1", projectName: "Line-following robot", currentMilestone: "Building",
    mentorNote: "Both IR sensors read the line now. Next class: make the left motor slow down on a turn.", weeksAgo: 3 },
  { courseName: "Graphic Design", level: "Level 1", projectName: "Logo for a neighbourhood bakery", currentMilestone: "Polishing",
    mentorNote: "Lovely idea with the wheat stalk. Try the logo in one colour too, so it works on a stamp.", weeksAgo: 3 },
  { courseName: "Coding with Scratch", level: "Level 2", projectName: "Quiz game on Indian states", currentMilestone: "Prototyping",
    mentorNote: "The score works. Add a timer and a 'try again' screen for wrong answers.", weeksAgo: 2 },
  { courseName: "3D Design", level: "Level 1", projectName: "Keychain with initials", currentMilestone: "Completed",
    mentorNote: "Printed and finished. Great job measuring the hole for the ring!", weeksAgo: 5, graduated: true },
];

const TEACHER_TASKS = (kid) => [
  { title: `Make a decimals and fractions worksheet for ${kid}`, description: "10 money problems, then 5 on the number line.", priority: "High", status: "Pending", dueInDays: 2 },
  { title: "Write the 2-week notes for the parent check-in", description: "What went well, the doubts raised, and the plan for the next month.", priority: "Medium", status: "In Progress", dueInDays: 4 },
  { title: "Add the robot wiring diagram to the Robotics course", description: "Photo of the board from today's class.", priority: "Low", status: "Pending", dueInDays: 6 },
  { title: "Check the turmeric indicator photos", description: "Done in class. Added to the report as a solved problem.", priority: "Medium", status: "Completed", dueInDays: -3 },
];

// Weekly subject plan from the website's Class 7 page
const DAY_PLAN = {
  1: "Maths and English",
  2: "Science and Hindi",
  3: "Maths and Social Science",
  4: "Science experiment at home and English writing",
  5: "Social Science map project and a sit-with-self session",
};

// ---------------------------------------------------------------------------------------

const connect = async () => {
  require("../db/conn");
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve, reject) => {
      mongoose.connection.once("open", resolve);
      mongoose.connection.once("error", reject);
    });
  }
};

const removeSyllabus = async ({ username, course, id }) => {
  const header = await UserSyllabus.findOne(id ? { _id: id } : { username, name: course }).lean();
  const count = await UserNode.countDocuments(header ? { syllabus: header._id } : { username, course });
  if (header) await deleteSyllabus(header);
  else await UserNode.deleteMany({ username, course });
  return count;
};

// Takes out everything an earlier run added. restoreFields: also put back the old profile fields.
const removeDemo = async (manifest, { restoreFields }) => {
  const c = manifest.created || {};
  const del = async (Model, ids) => (ids && ids.length ? (await Model.deleteMany({ _id: { $in: ids } })).deletedCount : 0);
  const counts = {
    syllabus: c.syllabusCourse ? await removeSyllabus(c.syllabusCourse) : 0,
    courses: await del(CourseEnrollment, c.courses),
    classes: await del(Event, c.events),
    tasks: await del(Task, c.tasks),
    chats: await del(ConnectionRequest, c.connections),
    admissions: await del(Admission, c.admissions),
    assessments: await del(Assessment, c.assessments),
  };
  for (const [userId, added] of Object.entries(manifest.userAdds || {})) {
    const pull = {};
    if (added.reportIds?.length) pull.tasks = { _id: { $in: added.reportIds } };
    if (added.notificationIds?.length) pull.notifications = { _id: { $in: added.notificationIds } };
    if (added.followers?.length) pull.followers = { $in: added.followers };
    if (added.following?.length) pull.following = { $in: added.following };
    if (Object.keys(pull).length) await User.updateOne({ _id: userId }, { $pull: pull });
  }
  if (restoreFields) {
    for (const [userId, fields] of Object.entries(manifest.originals || {})) {
      const set = {};
      const unset = {};
      for (const f of TRACKED_FIELDS) {
        if (!(f in fields)) continue;
        if (fields[f] === null || fields[f] === undefined) unset[f] = "";
        else set[f] = fields[f];
      }
      const update = {};
      if (Object.keys(set).length) update.$set = set;
      if (Object.keys(unset).length) update.$unset = unset;
      if (Object.keys(update).length) await User.updateOne({ _id: userId }, update);
    }
  }
  return counts;
};

const describeCounts = (counts) =>
  Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing";

const run = async () => {
  await connect();
  const oldManifest = await manifests().findOne({ _id: MANIFEST_ID });

  // ---------- --remove ----------
  if (REMOVE) {
    if (!oldManifest) {
      console.log("No demo data found. Nothing to remove.");
      return;
    }
    console.log(`Demo data from ${moment(oldManifest.seededAt).tz(TZ).format("D MMM YYYY, h:mm A")} IST for ${Object.values(oldManifest.usernames).join(", ")}.`);
    if (DRY_RUN) {
      console.log("Dry run: would remove it and put the changed profile fields back. Run again without --dry-run.");
      return;
    }
    const counts = await removeDemo(oldManifest, { restoreFields: true });
    await manifests().deleteOne({ _id: MANIFEST_ID });
    console.log(`Removed: ${describeCounts(counts)}, plus the report entries, alerts and follows it added. Profile fields put back.`);
    return;
  }

  // ---------- checks ----------
  const users = {};
  for (const [kind, username] of Object.entries(USERNAMES)) {
    users[kind] = await User.findOne({ username });
    if (!users[kind]) throw new Error(`No account with username "${username}" (${kind}). Nothing was changed.`);
  }
  const { student, teacher, parent } = users;
  if (new Set([student.id, teacher.id, parent.id]).size !== 3) throw new Error("The student, teacher and parent must be 3 different accounts.");
  for (const [kind, u] of Object.entries(users)) {
    if (u.isAdmin) throw new Error(`@${u.username} (${kind}) is an admin account. Use test accounts only. Nothing was changed.`);
  }

  console.log(DRY_RUN ? "DRY RUN: nothing will be saved.\n" : "");
  for (const [kind, u] of Object.entries(users)) {
    console.log(`${kind.padEnd(7)} @${u.username}  ${u.name}  ${maskEmail(u.email)}  role now: ${u.role || "User"}`);
  }
  if (oldManifest) {
    console.log(`\nDemo data from ${moment(oldManifest.seededAt).tz(TZ).format("D MMM YYYY, h:mm A")} IST is there. It will be replaced with a fresh copy.`);
  }

  // Things the accounts already have that this script must not overwrite
  const ours = (list, id) => (list || []).some((x) => String(x) === String(id));
  const existingAdmission = await Admission.findOne({ parent: parent._id }).select("_id admissionStage");
  const skipAdmission = existingAdmission && !ours(oldManifest?.created?.admissions, existingAdmission._id);
  const existingChat = await ConnectionRequest.findOne({ $or: [
    { sender: parent._id, receiver: teacher._id }, { sender: teacher._id, receiver: parent._id },
  ] }).select("_id status");
  const skipChat = existingChat && !ours(oldManifest?.created?.connections, existingChat._id);
  const ownCourse = oldManifest?.created?.syllabusCourse;
  const sameName = await UserSyllabus.findOne({ username: student.username, name: COURSE }).select("_id").lean();
  const courseIsOurs = ownCourse && ownCourse.username === student.username && ownCourse.course === COURSE &&
    (!ownCourse.id || !sameName || String(sameName._id) === String(ownCourse.id));
  const skipSyllabus = !courseIsOurs && Boolean(sameName || await UserNode.exists({ username: student.username, course: COURSE }));

  // Profile changes
  const kid = firstName(student);
  const profile = {
    student: { role: "Student", isTestAccount: true, assignedTeacher: teacher.username, classSemester: "Class 7",
      schoolCollege: "CuTe Learning (homeschool, NIOS route)", subjects: ["Mathematics", "Science", "English", "Social Science", "Hindi"],
      dashboardLayout: OVERVIEW_LAYOUTS.student },
    teacher: { role: "Teacher", isTestAccount: true, isVerifiedStaff: true, staffApprovalRequested: false,
      ...(teacher.qualifications ? {} : { qualifications: "CuTe teacher: Maths, Science and Robotics" }),
      dashboardLayout: OVERVIEW_LAYOUTS.teacher },
    parent: { role: "Parent", isTestAccount: true, isVerifiedParent: true, parentVerificationRequested: false,
      dashboardLayout: OVERVIEW_LAYOUTS.parent },
  };
  console.log("\nProfile changes:");
  for (const [kind, fields] of Object.entries(profile)) {
    const changes = Object.entries(fields)
      .filter(([f, v]) => f === "dashboardLayout"
        ? layoutKey(users[kind][f]) !== layoutKey(v)
        : JSON.stringify(users[kind][f] ?? null) !== JSON.stringify(v))
      .map(([f, v]) => f === "dashboardLayout"
        ? `Overview layout → ${v.map((x) => x.id).join(", ")}`
        : `${f} → ${Array.isArray(v) ? v.join(", ") : v}`);
    console.log(`  @${users[kind].username}: ${changes.length ? changes.join("; ") : "none"}`);
  }

  // Class days: 6 weekdays before today and 4 from today, 4:00 to 5:30 PM India time
  const today = moment.tz(TZ).startOf("day");
  const before = [];
  for (let d = today.clone(); before.length < 6;) { d.subtract(1, "day"); if (isWeekday(d)) before.unshift(d.clone()); }
  const after = [];
  for (let d = today.clone(); after.length < 4; d.add(1, "day")) { if (isWeekday(d)) after.push(d.clone()); }
  const classDays = [...before, ...after];
  const lastClassDay = classDays[classDays.length - 1];
  const checkInDay = lastClassDay.clone().add(1, "day");
  while (checkInDay.isoWeekday() !== 6) checkInDay.add(1, "day");
  const now = new Date();

  console.log("\nDemo data to add:");
  console.log(`  syllabus tracker: ${skipSyllabus ? `SKIPPED (@${student.username} already has a "${COURSE}" course)` : `"${COURSE}", 4 subjects, real NCERT chapters, 4 doubts`}`);
  console.log(`  classes: 10 induction classes ${classDays[0].format("D MMM")} to ${lastClassDay.format("D MMM")}, 4:00 to 5:30 PM IST, and a parent-teacher check-in on ${checkInDay.format("ddd D MMM")}`);
  const chatNow = skipChat
    ? (REPLACE ? `DELETES the existing chat between @${parent.username} and @${teacher.username} (status ${existingChat.status}), then ` : `SKIPPED (a chat between @${parent.username} and @${teacher.username} already exists, status ${existingChat.status}; add --replace to swap it)`)
    : "";
  const admissionNow = skipAdmission
    ? (REPLACE ? `DELETES @${parent.username}'s existing admission (stage ${existingAdmission.admissionStage}), then ` : `SKIPPED (@${parent.username} already has an admission at stage ${existingAdmission.admissionStage}; add --replace to swap it)`)
    : "";
  console.log(`  parent-teacher chat: ${skipChat && !REPLACE ? chatNow : `${chatNow}9 messages over the last 10 days`}`);
  console.log(`  admission: ${skipAdmission && !REPLACE ? admissionNow : `${admissionNow}stage 6 of 6 with @${student.username} linked as the child and @${teacher.username} as mentor`}`);
  console.log("  courses: 4 skill courses with projects (Robotics, Graphic Design, Coding with Scratch, 3D Design)");
  console.log("  report: 6 problems solved (Planetary Path)");
  console.log("  teacher tasks: 4");
  console.log("  alerts in the bell: 3 each; all three accounts follow each other");

  if (DRY_RUN) {
    console.log("\nDry run done. Run again without --dry-run to save.");
    return;
  }

  // ---------- --replace: the accounts' own admission / chat make way for the demo copy ----------
  if (REPLACE && skipAdmission) {
    await Assessment.deleteMany({ admission: existingAdmission._id });
    await Admission.deleteOne({ _id: existingAdmission._id });
    console.log(`\nDeleted @${parent.username}'s own admission (stage ${existingAdmission.admissionStage}).`);
  }
  if (REPLACE && skipChat) {
    await ConnectionRequest.deleteOne({ _id: existingChat._id });
    console.log(`Deleted the chat between @${parent.username} and @${teacher.username}.`);
  }

  // ---------- replace an earlier copy ----------
  if (oldManifest) {
    const counts = await removeDemo(oldManifest, { restoreFields: false });
    console.log(`\nOld copy removed (${describeCounts(counts)}).`);
  }

  // Keep the first run's original profile values, so --remove restores the real ones
  const originals = {};
  for (const u of [student, teacher, parent]) {
    const kept = oldManifest?.originals?.[u.id];
    const current = u.toObject();
    // A field tracked since that first run (like dashboardLayout) takes its value from now
    originals[u.id] = { ...Object.fromEntries(TRACKED_FIELDS.map((f) => [f, current[f] ?? null])), ...(kept || {}) };
  }
  const manifest = {
    _id: MANIFEST_ID,
    seededAt: now,
    usernames: USERNAMES,
    originals,
    created: { courses: [], events: [], tasks: [], connections: [], admissions: [], assessments: [] },
    userAdds: {},
  };
  // Save the manifest first, so a run that stops halfway can still be removed
  const saveManifest = () => manifests().replaceOne({ _id: MANIFEST_ID }, manifest, { upsert: true });
  await saveManifest();

  // ---------- profiles ----------
  await User.updateOne({ _id: student._id }, { $set: profile.student });
  await User.updateOne({ _id: teacher._id }, { $set: profile.teacher });
  await User.updateOne({ _id: parent._id }, { $set: profile.parent });

  // ---------- follows ----------
  const pairs = [[student, teacher], [teacher, student], [parent, teacher], [teacher, parent], [parent, student], [student, parent]];
  const adds = (id) => (manifest.userAdds[id] = manifest.userAdds[id] || { reportIds: [], notificationIds: [], followers: [], following: [] });
  for (const [from, to] of pairs) {
    const fresh = await User.findById(from._id).select("following");
    if ((fresh.following || []).some((x) => String(x) === to.id)) continue;
    await User.updateOne({ _id: from._id }, { $addToSet: { following: to._id } });
    await User.updateOne({ _id: to._id }, { $addToSet: { followers: from._id } });
    adds(from.id).following.push(to._id);
    adds(to.id).followers.push(from._id);
  }
  await saveManifest();

  // ---------- syllabus tracker ----------
  if (!skipSyllabus) {
    const syllabus = await UserSyllabus.create({ username: student.username, name: COURSE, givenBy: teacher.username });
    manifest.created.syllabusCourse = { username: student.username, course: COURSE, id: syllabus._id };
    await saveManifest();
    const nodes = [];
    const add = (title, level, parentId, order, item = {}) => {
      const node = { _id: new mongoose.Types.ObjectId(), username: student.username, course: COURSE, syllabus: syllabus._id,
        title, level, parentId, order, status: item.done ? "completed" : "not_started", hasDoubt: !!item.doubt, isCustom: false,
        ...((item.done || item.doubt) && { lastUpdated: daysAgo(1, "18:30") }),
        ...(item.doubt && { doubtAt: daysAgo(1, "18:30") }) };
      nodes.push(node);
      return node._id;
    };
    SYLLABUS.forEach((subject, si) => {
      const subjectId = add(subject.title, 1, null, si);
      subject.chapters.forEach((chapter, ci) => {
        const chapterId = add(chapter.title, 2, subjectId, ci, chapter);
        (chapter.topics || []).forEach((topic, ti) => add(topic.title, 3, chapterId, ti, topic));
      });
    });
    await UserNode.insertMany(nodes);
  }

  // ---------- skill courses ----------
  for (const c of COURSES) {
    const startDate = daysAgo(c.weeksAgo * 7, "16:00");
    const doc = await CourseEnrollment.create({
      studentId: student._id, teacherId: teacher._id, courseName: c.courseName, level: c.level,
      projectName: c.projectName, currentMilestone: c.currentMilestone, mentorNote: c.mentorNote, startDate,
      ...(c.graduated ? { status: "graduated", endDate: daysAgo(6, "17:30"), studentAcceptedGraduation: true } : {}),
    });
    manifest.created.courses.push(doc._id);
  }
  await saveManifest();

  // ---------- report (Planetary Path) ----------
  const fresh = await User.findById(student._id).select("tasks");
  const startWeek = Math.max(0, ...(fresh.tasks || []).map((t) => Number(t.week) || 0));
  const reportItems = REPORT(kid).map((r, i) => ({ _id: new mongoose.Types.ObjectId(), week: String(startWeek + i + 1), question: r.question, answer: r.answer, link: r.link || "" }));
  await User.updateOne({ _id: student._id }, { $push: { tasks: { $each: reportItems } } });
  adds(student.id).reportIds.push(...reportItems.map((r) => r._id));
  await saveManifest();

  // ---------- induction classes + check-in ----------
  const classEntries = [];
  for (const [i, day] of classDays.entries()) {
    const start = at(day, "16:00");
    const end = at(day, "17:30");
    const ev = await Event.create({
      title: `Class 7 induction, class ${i + 1} of 10: ${DAY_PLAN[day.isoWeekday()]}`,
      date: start, type: "class", color: "bg-brand-blue", user: teacher._id, meetLink: MEET,
      description: `**10-Day Induction Phase**\n\nStudent: ${student.name}\nTeacher: ${teacher.name}\nPathway: NIOS\nToday: ${DAY_PLAN[day.isoWeekday()]}`,
      guests: [parent.username, student.username],
      reminderMinutes: 15, reminderSent: true, // demo: no reminder pings
    });
    manifest.created.events.push(ev._id);
    classEntries.push({ date: start, endDate: end, startTime: "16:00", endTime: "17:30", timeZone: TZ,
      eventId: ev._id, status: end < now ? "completed" : "scheduled" });
  }
  const checkInStart = at(checkInDay, "11:00");
  const checkIn = await Event.create({
    title: `Parent-teacher check-in: ${kid}'s first 2 weeks`, date: checkInStart, type: "class", color: "bg-brand-orange",
    user: teacher._id, meetLink: MEET, guests: [parent.username],
    description: "30 minutes. What went well, the doubts raised so far, and the plan for the next month.",
    reminderMinutes: 15, reminderSent: true,
  });
  manifest.created.events.push(checkIn._id);
  await saveManifest();

  // ---------- parent-teacher chat (Expert Connect) ----------
  let chatId = null;
  const chatPreview = {};
  if (!skipChat || REPLACE) {
    const T = teacher._id;
    const P = parent._id;
    const msgs = [
      [T, 10, "18:05", `👋 Hello ${parent.name}! I will be your teacher for the upcoming induction classes. Feel free to message me here if you have any questions before we begin!`],
      [P, 10, "19:20", `Thank you! ${kid} is a little nervous about online classes. Should we keep anything ready for the first day?`],
      [T, 10, "19:45", "Just a notebook, a pencil and a quiet corner. The first class is mostly getting to know each other. No tests!"],
      [P, 8, "18:10", `${kid} came out of today's class smiling and could not stop talking about the turmeric experiment.`],
      [T, 8, "18:40", `So glad to hear that! ${kid} asked great questions. This week we keep the experiments going in Science and start decimals in Maths.`],
      [P, 4, "20:15", `Small question: is it fine if ${kid} does the worksheet in the evening instead of right after class?`],
      [T, 4, "20:32", `Of course, any time that day works. If ${kid} gets stuck, they can mark a doubt in the Syllabus Tracker and I'll pick it up in the next class.`],
      [T, 1, "17:50", `Quick update: ${kid} compared decimals on a number line without any help today. I've added it to the report.`],
      [P, 1, "18:30", `That's wonderful, thank you ${firstName(teacher)}! See you at the check-in on ${checkInDay.format("dddd")}.`],
    ].map(([sender, ago, time, text]) => ({ sender, text, createdAt: daysAgo(ago, time) }));
    const chat = await ConnectionRequest.create({
      sender: parent._id, receiver: teacher._id, status: "accepted",
      message: "Automated connection established for your upcoming induction classes.",
      meetingDate: checkInStart, meetingLink: MEET, messages: msgs,
    });
    chatId = chat._id;
    chatPreview.teacher = msgs.filter((m) => String(m.sender) === String(P)).pop().text;
    chatPreview.parent = msgs.filter((m) => String(m.sender) === String(T)).pop().text;
    manifest.created.connections.push(chat._id);
    await saveManifest();
  }

  // ---------- admission (parent portal, stage 6) ----------
  if (!skipAdmission || REPLACE) {
    const firstClass = classEntries[0];
    const admission = new Admission({
      parent: parent._id,
      admissionStage: 6,
      leadDetails: { childAge: 12, currentSchooling: "CBSE school, Class 6 (left at the end of the year)" },
      stage1_Discovery: {
        counselorSummary: `Parent wants less pressure and more 1:1 attention. ${kid} loves building things and gets anxious before tests.`,
        completedAt: moment(firstClass.date).subtract(28, "days").toDate(),
      },
      stage2_Assessment: { status: "completed" },
      stage3_Recommendation: {
        status: "completed",
        recommendedPathway: "NIOS",
        classEquivalent: "Class 7",
        classDuration: "1.5 Hours/Day",
        workingPlan: `Start with hands-on Science and money-based Maths to rebuild confidence. Short reading every day for English. Sit-with-self sessions on Fridays for test anxiety. Robotics and design as hobby tracks.`,
        scholarshipPercent: 48,
        suggestedSchedule: "Monday to Friday, 4:00 to 5:30 PM",
        recommendedMentor: teacher._id,
        presentationNotes: "Founding Families place: full 48% scholarship.",
        feePaid: true,
        transactionRef: "DEMO (no real payment)",
        approvedByParent: true,
        completedAt: moment(firstClass.date).subtract(10, "days").toDate(),
      },
      stage4_ClassesBegin: {
        classesStartDate: firstClass.date,
        assignedClassroomId: teacher.username,
        meetLink: MEET,
        scheduledClasses: classEntries,
        studentName: student.name,
        preferredStartTime: "16:00",
        preferredEndTime: "17:30",
        preferredTimeZone: TZ,
        refundWindowEndsAt: classEntries[4].endDate,
        status: "started",
      },
      stage5_Confirmation: {
        draftStudentDetails: { studentName: student.name, studentUsername: student.username, studentEmail: student.email, studentDob: student.dob || "" },
        enrollmentFormCompleted: true,
        documentsVerified: true,
        studentProfileCreated: true,
        studentUser: student._id,
        internalOnboardingDone: true,
        confirmedAt: classEntries[4].endDate,
      },
      stage6_Observation: {
        observationEndDate: classEntries[9].endDate,
        teacherBaselineNotes: `Strong at reasoning when the problem is hands-on. Needs short tasks and time to think aloud. Doubts are being raised more freely each week.`,
        firstParentReportGenerated: false,
      },
    });
    const assessment = new Assessment({
      admission: admission._id,
      parent: parent._id,
      currentStep: 3,
      questionnaire: {
        learningStyle: "Kinesthetic (Hands-on & Movement)",
        strengths: ["Science & Discovery", "Math & Logic", "Technology & Coding"],
        struggles: "Gets anxious before tests and loses interest in long reading.",
        timeCommitment: "3-4 Hours (Moderate involvement)",
        techReady: "Dedicated Laptop/Tablet",
        internetConnection: "High-Speed Fiber / Broadband",
      },
      liveTest: { status: "completed", teacherBaselineNotes: "Class 6 Maths mostly secure; decimals and word problems need work. Reads well but slowly." },
    });
    admission.stage2_Assessment.assessmentRecord = assessment._id;
    await assessment.save();
    manifest.created.assessments.push(assessment._id);
    await admission.save();
    manifest.created.admissions.push(admission._id);
    await saveManifest();
  }

  // ---------- teacher tasks ----------
  for (const t of TEACHER_TASKS(kid)) {
    const doc = await Task.create({
      title: t.title, description: t.description, priority: t.priority, status: t.status,
      assignedTo: [teacher._id], dueDate: at(moment.tz(TZ).startOf("day").add(t.dueInDays, "days"), "18:00"),
    });
    manifest.created.tasks.push(doc._id);
  }
  await saveManifest();

  // ---------- alerts in the bell (same wording as the real ones) ----------
  const nextClass = classEntries.find((c) => c.status === "scheduled");
  const note = (message, link, triggeredBy, hoursAgo, isRead) => ({
    _id: new mongoose.Types.ObjectId(), message, link, triggeredBy, isRead,
    date: new Date(Date.now() - hoursAgo * 3600000),
  });
  const alerts = {
    [teacher.id]: [
      note(`🙋‍♂️ ${student.name} raised a doubt in Mathematics: Simplifying expressions.`, "/syllabus", student.username, 3, false),
      chatId && note(newMessageAlert(parent.name, chatPreview.teacher), `/portal:${chatId}`, parent.username, 26, false),
      note(`🎓 A new student (${student.name}) has been assigned to you!`, "/management", "System", 150, true),
    ],
    [student.id]: [
      note(`📝 Congratulations! A new planet ${reportItems[reportItems.length - 1].week} has been added to your report.`, "/report", teacher.username, 24, false),
      nextClass && note(`📅 Your next class is ${moment(nextClass.date).tz(TZ).format("ddd D MMM, h:mm A")}.`, "/schedule", "System", 5, false),
      note(`👨‍🏫 You have been assigned a new mentor: ${teacher.username}.`, `/profile/${teacher.username}`, "System", 150, true),
    ],
    [parent.id]: [
      chatId && note(newMessageAlert(teacher.name, chatPreview.parent), `/portal:${chatId}`, teacher.username, 27, false),
      nextClass && note(`📅 ${kid}'s next class is ${moment(nextClass.date).tz(TZ).format("ddd D MMM, h:mm A")}.`, "/schedule", "System", 5, false),
      note(`✅ Admission confirmed: ${kid} is now a CuTe student.`, "/homeschool-application", "System", 72, true),
    ],
  };
  for (const [userId, list] of Object.entries(alerts)) {
    const items = list.filter(Boolean);
    await User.updateOne({ _id: userId }, { $push: { notifications: { $each: items, $position: 0 } } });
    adds(userId).notificationIds.push(...items.map((n) => n._id));
  }
  await saveManifest();

  console.log(`\nDone. Demo data saved for @${student.username}, @${teacher.username} and @${parent.username}.`);
  console.log("Run this again the day before a demo to refresh the class dates. Remove it all with --remove.");
};

run()
  .then(async () => { await mongoose.disconnect(); process.exit(0); })
  .catch(async (err) => { console.error(err.message || err); await mongoose.disconnect().catch(() => {}); process.exit(1); });
