// Changing the email someone signs in with: from Settings (router/changeEmail.js, with a code
// sent to the new email) or by an admin in Management.
const User = require("../models/userSchema");
const Lead = require("../models/Lead");
const transporter = require("./transporter");
const actionTemplate = require("./actionTemplate");
const sendAutoNotification = require("./notify");
const { escapeRegex } = require("./regex");

const cleanEmail = (email) => String(email ?? "").toLowerCase().trim();
const sameEmail = (email) => ({ $regex: new RegExp(`^${escapeRegex(email)}$`, "i") });

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What is wrong with `email` as the new email of `user`, or "" */
const problemWithNewEmail = async (user, email) => {
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) || email.length > 254) return "Please enter a valid email.";
  if (email === cleanEmail(user.email)) return "This is already the email of this account.";
  if (await User.exists({ email: sameEmail(email), _id: { $ne: user._id } })) return "Another account already uses this email.";
  return "";
};

// j•••@gmail.com: enough to recognise it
const hidden = (email) => email.replace(/^(.)[^@]*/, "$1•••");

const sendNotice = (user, to, title, text) =>
  transporter.sendMail({
    from: process.env.EMAIL,
    to,
    subject: title,
    html: actionTemplate(escapeHtml(user.name || user.username), title, text),
  }, (error) => { if (error) console.error("Email change notice failed:", error.message); });

/** Everything that goes with a new email. `email` has passed problemWithNewEmail. */
const moveToEmail = async (app, user, email, { admin } = {}) => {
  const before = cleanEmail(user.email);
  // googleId belongs to the old email; Google sign-in finds accounts by email and links again.
  // The email before this is part of the filter, so two changes at once can't mix.
  const { modifiedCount } = await User.updateOne(
    { _id: user._id, email: user.email },
    { $set: { email, ...(admin ? {} : { isEmailVerified: true }) }, $unset: { googleId: 1 } }
  );
  if (!modifiedCount) throw new Error("The email was changed by someone else at the same time");

  await Lead.updateMany({ email: sameEmail(before) }, { $set: { email } }).catch((err) => console.error("Lead email update failed:", err.message));

  const who = `your account <b>@${escapeHtml(user.username)}</b>`;
  const by = admin ? "Our team" : "You";
  sendNotice(user, before, "The email of your CuTe Learning account was changed",
    `${by} changed the email of ${who} to <b>${escapeHtml(hidden(email))}</b>. This old email no longer signs you in.<br><br>If you didn't want this, call or WhatsApp us straight away on +91 73001 99100 and we will put it back.`);
  sendNotice(user, email, "This is now the email of your CuTe Learning account",
    `${by} changed the email of ${who}. From now on, sign in with <b>${escapeHtml(email)}</b>. Your password stays the same.<br><br>Invites to calls and classes that are already planned were sent to your old email. You can also join them from the app.`);
  await sendAutoNotification(app, user._id, `✉️ The email of your account is now ${email}.`, "settings", admin || user.username);
};

module.exports = { cleanEmail, problemWithNewEmail, moveToEmail };
