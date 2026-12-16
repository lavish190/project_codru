// Role guards. Use after `authenticate` (they read req.user).
const requireAdmin = (req, res, next) => {
  if (req.user && req.user.isAdmin) return next();
  return res.status(403).json({ error: "Admin access required" });
};

// CuTe team members (CRM / WhatsApp / blogs) and admins.
const isStaff = (user) => !!(user && (user.isAdmin || user.isCuTeTeam));
const requireStaff = (req, res, next) => {
  if (isStaff(req.user)) return next();
  return res.status(403).json({ error: "Team access required" });
};

// A teacher whose account an admin has approved (isVerifiedStaff)
const isVerifiedTeacher = (user) =>
  !!(user && String(user.role || "").toLowerCase() === "teacher" && user.isVerifiedStaff);

// Admin, or the verified teacher this student is assigned to
const canManageStudent = (user, student) =>
  !!(user && student && (user.isAdmin ||
    (isVerifiedTeacher(user) && student.assignedTeacher && student.assignedTeacher === user.username)));

// Never sent to the browser
const PRIVATE_USER_FIELDS = "-password -pushSubscriptions -notifications -googleId";

// Socket.io room that only verified staff sockets join (WhatsApp inbox live updates)
const STAFF_ROOM = "cute-staff";

module.exports = { requireAdmin, requireStaff, isStaff, isVerifiedTeacher, canManageStudent, PRIVATE_USER_FIELDS, STAFF_ROOM };
