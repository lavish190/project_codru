// Signed-in devices ("Manage devices").
// Every login token belongs to one LoginSession record. A token works only while its record
// hasn't been ended, so signing a device out stops it at its next request.
// Tokens made before this list existed have no "sid". They keep working: their id is worked
// out from the token itself, and the record is written the first time they are used.
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const LoginSession = require("../models/loginSessionSchema");
const User = require("../models/userSchema");
const { STAFF_ROOM } = require("../middleware/requireRole");

const DAY = 24 * 60 * 60 * 1000;
const TOUCH_EVERY = 5 * 60 * 1000; // "last active" is saved at most this often

const sidOf = (decoded, token) =>
  decoded.sid || crypto.createHash("sha256").update(String(token)).digest("hex").slice(0, 24);

// The record outlives its token by a day, so a valid token always finds it
const recordExpiry = (tokenExpiresAt) => new Date(tokenExpiresAt + DAY);

const deviceIdOf = (req) => {
  const id = String(req?.headers?.["x-device"] || "");
  return /^[a-z0-9-]{8,64}$/i.test(id) ? id : "";
};

// "Chrome on Windows", from the browser's own description of itself. An iPad says it is a
// Mac there, so our app starts an iPad's device id with "ipad-".
const describeDevice = (req) => {
  const ua = String(req?.headers?.["user-agent"] || "");
  const has = (re) => re.test(ua);

  let system = "";
  let kind = "computer";
  if (has(/iPad/) || deviceIdOf(req).startsWith("ipad-")) [system, kind] = ["iPad", "tablet"];
  else if (has(/iPhone|iPod/)) [system, kind] = ["iPhone", "phone"];
  else if (has(/Android/)) [system, kind] = has(/Mobile/) ? ["Android phone", "phone"] : ["Android tablet", "tablet"];
  else if (has(/CrOS/)) system = "Chromebook";
  else if (has(/Windows/)) system = "Windows";
  else if (has(/Macintosh|Mac OS X/)) system = "Mac";
  else if (has(/Linux/)) system = "Linux";

  let browser = "";
  if (has(/Electron/)) browser = "CuTe Learning app";
  else if (has(/Edg(e|A|iOS)?\//)) browser = "Edge";
  else if (has(/OPR\/|OPiOS|OPT\//)) browser = "Opera";
  else if (has(/SamsungBrowser/)) browser = "Samsung Internet";
  else if (has(/Firefox|FxiOS/)) browser = "Firefox";
  else if (has(/Chrome|CriOS/)) browser = "Chrome";
  else if (has(/Safari/)) browser = "Safari";

  return { kind, device: [browser || "A browser", system].filter(Boolean).join(" on ") };
};

// Signs devices out: the token stops working, notifications stop going there, and an open
// page there is told straight away. `filter` picks the sessions; returns how many ended.
const endSessions = async (app, filter) => {
  const sessions = await LoginSession.find({ ...filter, endedAt: null }).select("_id user pushEndpoint").lean();
  if (!sessions.length) return 0;
  const ids = sessions.map((s) => s._id);
  await LoginSession.updateMany({ _id: { $in: ids } }, { $set: { endedAt: new Date(), pushEndpoint: "" } });

  await Promise.all(
    sessions.filter((s) => s.pushEndpoint).map((s) =>
      User.updateOne({ _id: s.user }, { $pull: { pushSubscriptions: { endpoint: s.pushEndpoint } } })
    )
  );

  const io = app?.get?.("io");
  if (io) {
    const ended = new Set(ids.map(String));
    try {
      for (const sock of await io.fetchSockets()) {
        if (!ended.has(String(sock.data?.sid || ""))) continue;
        sock.emit("session-ended", { sid: sock.data.sid });
        if (sock.data.username) sock.leave(sock.data.username);
        sock.leave(STAFF_ROOM);
      }
    } catch (err) {
      console.error("Could not tell the signed-out device:", err.message);
    }
  }
  return sessions.length;
};

// One line per browser: an older sign-in of the same person on the same browser is replaced.
// Its push address moves to the new one, because it's the same browser.
const replaceOnSameDevice = async (userId, deviceId, keepId) => {
  if (!deviceId) return;
  const older = await LoginSession.find({ user: userId, deviceId, endedAt: null, _id: { $ne: keepId } })
    .select("pushEndpoint").lean();
  if (!older.length) return;
  await LoginSession.updateMany(
    { _id: { $in: older.map((s) => s._id) } },
    { $set: { endedAt: new Date(), pushEndpoint: "" } }
  );
  const push = older.find((s) => s.pushEndpoint)?.pushEndpoint;
  if (push) await LoginSession.updateOne({ _id: keepId, pushEndpoint: "" }, { $set: { pushEndpoint: push } });
};

// For a token whose signature, user and tokenVersion are already checked: the id of its
// session, or null when that device has been signed out. `req` is left out where there is
// no web request (live connections); then nothing is written.
const checkSession = async (decoded, token, req) => {
  const id = sidOf(decoded, token);
  const session = await LoginSession.findById(id).lean();

  if (!session) {
    if (decoded.sid) return null;
    if (!req) return id;
    await LoginSession.updateOne(
      { _id: id },
      {
        $setOnInsert: {
          user: decoded._id, deviceId: deviceIdOf(req), ...describeDevice(req), method: "",
          createdAt: new Date(decoded.iat * 1000), lastActiveAt: new Date(), endedAt: null,
          expiresAt: recordExpiry(decoded.exp * 1000), pushEndpoint: "",
        },
      },
      { upsert: true }
    ).catch((err) => { if (err.code !== 11000) throw err; }); // two first requests at once
    return id;
  }
  if (session.endedAt || String(session.user) !== String(decoded._id)) return null;

  if (req) {
    const deviceId = deviceIdOf(req);
    // Google sign-in makes the session before the app has said which browser it is
    const firstSeen = deviceId && !session.deviceId;
    if (firstSeen || Date.now() - new Date(session.lastActiveAt).getTime() > TOUCH_EVERY) {
      const set = { lastActiveAt: new Date(), ...describeDevice(req) };
      if (firstSeen) set.deviceId = deviceId;
      LoginSession.updateOne({ _id: id }, { $set: set })
        .then(() => (firstSeen ? replaceOnSameDevice(session.user, deviceId, session._id) : null))
        .catch((err) => console.error("Could not update a signed-in device:", err.message));
    }
  }
  return id;
};

// "Sign out" on the device itself. A token from before this list may have no record yet, so
// one is written as ended; otherwise that token would still work.
const endByToken = async (app, token) => {
  let decoded;
  try { decoded = jwt.verify(String(token || ""), process.env.TOKEN_SECRET); } catch { return; }
  if (!decoded._id) return;
  const id = sidOf(decoded, token);
  if (await endSessions(app, { _id: id, user: decoded._id })) return;
  if (decoded.sid) return;
  await LoginSession.updateOne(
    { _id: id },
    { $setOnInsert: { user: decoded._id, endedAt: new Date(), expiresAt: recordExpiry(decoded.exp * 1000) } },
    { upsert: true }
  );
};

module.exports = {
  sidOf, recordExpiry, deviceIdOf, describeDevice, endSessions, replaceOnSameDevice, checkSession, endByToken,
};
