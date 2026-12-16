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

// Socket.io room that only verified staff sockets join (WhatsApp inbox live updates)
const STAFF_ROOM = "cute-staff";

module.exports = { requireAdmin, requireStaff, isStaff, STAFF_ROOM };
