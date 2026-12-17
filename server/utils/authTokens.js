// Login and password-reset tokens (U8, U10).
// Login tokens carry the user's tokenVersion ("tv"). Changing or resetting the password
// bumps tokenVersion, so every older token (other devices) stops working at once.
// Tokens issued before this change have no "tv" and count as version 0, which matches
// every account that hasn't changed its password since, so nobody is logged out early.
const jwt = require("jsonwebtoken");

const signLoginToken = (user, expiresIn = "14d") =>
  jwt.sign(
    { _id: user._id, username: user.username, role: user.role, isAdmin: user.isAdmin, tv: user.tokenVersion || 0 },
    process.env.TOKEN_SECRET,
    { expiresIn }
  );

const tokenVersionMatches = (decoded, user) => (decoded.tv || 0) === (user.tokenVersion || 0);

// Reset links use their own secret, made from the login secret plus the current
// password hash: a login token can't be used as a reset link (or the reverse), and
// once the password changes the link stops working, so each link works only once.
const resetSecret = (user) => `${process.env.TOKEN_SECRET}:reset:${user.password || "no-password"}:${user.tokenVersion || 0}`;

const signResetToken = (user) =>
  jwt.sign({ userId: String(user._id), purpose: "reset" }, resetSecret(user), { expiresIn: "1h" });

// Returns the user the link is for, or null if it's invalid, expired or already used
const verifyResetToken = async (token, User) => {
  const decoded = jwt.decode(token);
  if (!decoded || decoded.purpose !== "reset" || !decoded.userId) return null;
  const user = await User.findById(decoded.userId).select("+password");
  if (!user) return null;
  try {
    jwt.verify(token, resetSecret(user));
    return user;
  } catch {
    return null;
  }
};

// For code that reads a login token outside the authenticate middleware (sockets,
// optional-login routes): the user, or null if the token is invalid or expired, the
// account is banned, or the password has changed since (U8, U10).
const userFromLoginToken = async (token, User, select = "") => {
  try {
    const verified = jwt.verify(String(token || ""), process.env.TOKEN_SECRET);
    const user = await User.findById(verified._id).select(`${select} isBanned tokenVersion`.trim()).lean();
    if (!user || user.isBanned || !tokenVersionMatches(verified, user)) return null;
    return user;
  } catch {
    return null;
  }
};

module.exports = { signLoginToken, tokenVersionMatches, signResetToken, verifyResetToken, userFromLoginToken };
