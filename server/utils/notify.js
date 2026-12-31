const mongoose = require("mongoose"); // 🚨 Required for forcing the ID
const webpush = require("web-push"); 
const User = require("../models/userSchema"); 
const AuditLog = require("../models/auditLogSchema");

// options.allowBanned: still ping a suspended account (used for the suspension notice itself)
// options.skipEndpoint: no device notification to this one browser (the one just signed in on)
const sendAutoNotification = async (app, recipientId, message, link, triggeredBy, options = {}) => {
  try {
    const user = await User.findById(recipientId);
    if (!user) return;

    const safeLink = link.startsWith('/') ? link : `/${link}`;

    // 1. 🚨 THE ID FIX: Force a unique ID so React doesn't crash when rendering!
    const newNotif = {
      _id: new mongoose.Types.ObjectId(), 
      message: message,
      link: safeLink,
      triggeredBy: triggeredBy || "System",
      date: new Date(),
      isRead: false
    };

    // 2. 🚨 THE MONGODB FIX: Split Push and Pull into TWO separate operations
    // Step A: Push the new notification safely
    await User.findByIdAndUpdate(recipientId, {
      $push: {
        notifications: {
          $each: [newNotif],
          $position: 0 // Puts it at the top
        }
      }
    });

    // U13: keep a copy for the admin audit log (1 year), since the user's own copy
    // is cleared after 7 days. Same _id, so the log never shows it twice.
    AuditLog.create({
      _id: newNotif._id, recipient: user.username, recipientId: user._id,
      triggeredBy: newNotif.triggeredBy, action: message, link: safeLink, date: newNotif.date,
    }).catch((err) => console.error("Audit log write failed:", err.message));

    // Step B: The 1-Year Database Cleanup. Dates are saved as text ("Thu Dec 31 2026 ..."),
    // so they are compared here: a $lt in MongoDB goes by the weekday's letters and
    // deleted every new notification on Mondays, Thursdays and Fridays.
    const oneYearAgo = Date.now() - 365 * 24 * 60 * 60 * 1000;
    const oldIds = user.notifications.filter((n) => new Date(n.date).getTime() < oneYearAgo).map((n) => n._id);
    if (oldIds.length) {
      await User.findByIdAndUpdate(recipientId, { $pull: { notifications: { _id: { $in: oldIds } } } });
    }

    // RC5: a suspended account gets no device or live pings (the notification is still
    // saved, so it's there if the suspension is lifted)
    const canPing = !user.isBanned || options.allowBanned;

    // 3. Web Push Logic
    if (canPing && user.pushSubscriptions && user.pushSubscriptions.length > 0) {
      const pushPayload = JSON.stringify({
        title: `New Activity for ${user.name || user.username}`, // several people may share the device
        to: String(user._id), // tapping it opens the app as this person
        body: message,
        link: safeLink,
        notifId: String(newNotif._id) // lets the app mark it read when the device notification is tapped
      });

      let deadEndpoints = []; 

      const devices = user.pushSubscriptions.filter((sub) => sub.endpoint !== options.skipEndpoint);
      const pushPromises = devices.map(async (sub) => {
        try {
          await webpush.sendNotification(sub, pushPayload);
        } catch (pushErr) {
          if (pushErr.statusCode === 410 || pushErr.statusCode === 404) {
            deadEndpoints.push(sub.endpoint);
          } else {
            console.error("Web Push Error:", pushErr.statusCode);
          }
        }
      });

      await Promise.all(pushPromises);

      if (deadEndpoints.length > 0) {
        await User.findByIdAndUpdate(recipientId, {
          $pull: { pushSubscriptions: { endpoint: { $in: deadEndpoints } } }
        });
      }
    }

    // 4. Socket.io Real-time Ping
    if (canPing && app && app.get("io")) {
      app.get("io").to(user.username).emit("notification", newNotif);
    }

  } catch (error) {
    console.error("🚨 Auto-Notification Helper Error:", error);
  }
};

module.exports = sendAutoNotification;