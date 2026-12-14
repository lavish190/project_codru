const Counselor = require("../models/counselorSchema");

// Allows only admins and active admissions counselors. Must run after `authenticate`.
// Mirrors how /profile decides `isCounselor` for the dashboard.
const requireCounselor = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: "Unauthorized access" });
    }
    if (req.user.isAdmin) return next();

    const counselor = await Counselor.findOne({ user: req.user._id, isActive: true }).select("_id").lean();
    if (!counselor) {
      return res.status(403).json({ error: "Access denied. Counselors only." });
    }
    next();
  } catch (err) {
    console.error("Counselor check error:", err);
    res.status(500).json({ error: "Failed to verify counselor access." });
  }
};

module.exports = requireCounselor;
