// Sets req.user when a valid login token is sent; otherwise carries on as a guest.
// For public routes that answer differently for a logged-in user (e.g. "am I following?").
const jwt = require("jsonwebtoken");
const User = require("../models/userSchema");
const { tokenVersionMatches } = require("../utils/authTokens");
const { checkSession } = require("../utils/sessions");

const optionalAuth = async (req, res, next) => {
  try {
    const header = req.headers.authorization || "";
    if (header.startsWith("Bearer ")) {
      const token = header.split(" ")[1];
      const verified = jwt.verify(token, process.env.TOKEN_SECRET);
      const user = await User.findById(verified._id);
      if (user && !user.isBanned && tokenVersionMatches(verified, user) && await checkSession(verified, token, req)) {
        req.user = user;
        req.userId = user._id;
      }
    }
  } catch {
    // invalid or expired token: treat as a guest
  }
  next();
};

module.exports = optionalAuth;
