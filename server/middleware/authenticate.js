const jwt = require("jsonwebtoken");
const dotenv = require("dotenv");
dotenv.config();
const User = require("../models/userSchema");
const { requestTimeZone } = require("../utils/timezone");
const { tokenVersionMatches } = require("../utils/authTokens");
const { checkSession } = require("../utils/sessions");

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer")) {
      console.log("Token not found");
      return res.status(401).json({ message: "Unauthorized access" });
    }

    const token = authHeader.split(" ")[1];
    
    const verified = jwt.verify(token, process.env.TOKEN_SECRET);
    
    const user = await User.findOne({ _id: verified._id });

    if (!user) {
      return res.status(401).json({ error: "Unauthorized: User not found" });
    }
    // U8: a banned account is logged out everywhere, whatever token it holds
    if (user.isBanned) {
      return res.status(403).json({ error: "Your account has been suspended. Please contact support.", banned: true });
    }
    // U10: tokens from before the last password change (other devices) no longer work
    if (!tokenVersionMatches(verified, user)) {
      return res.status(401).json({ error: "Your password was changed. Please sign in again.", sessionEnded: true });
    }
    // Signed out from "Manage devices", or on the device itself
    const sid = await checkSession(verified, token, req);
    if (!sid) {
      return res.status(401).json({ error: "This device was signed out. Please sign in again.", sessionEnded: true });
    }

    req.token = token;
    req.sid = String(sid);
    req.user = user;
    req.userId = user._id;
    req.userID = user._id; // For all your previous code
    req.username = user.username;
    req.email = user.email;
    req.exp = verified.exp; 

    // Remember the browser's time zone so emails/reminders can show the reader's own time
    const tz = requestTimeZone(req);
    req.timeZone = tz;
    if (tz && user.timeZone !== tz) {
      user.timeZone = tz;
      User.updateOne({ _id: user._id }, { $set: { timeZone: tz } }).catch(() => {});
    }

    next();
  } catch (err) {
    res.status(401).json({ error: "Unauthorized: Invalid token" });
  }
};

module.exports = authenticate;