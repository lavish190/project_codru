// Class recordings play inside the app in Google's own player, so Google does the streaming.
// That player can't use our service account. It plays a private video only for a signed-in Google
// account, so the link is opened to "anyone with the link" while someone watches, and closed here.

const { google } = require("googleapis");
const OpenRecording = require("../models/openRecordingSchema");
const { withKeyLock } = require("./keyLock");

const OPEN_FOR = 4 * 60 * 60 * 1000; // long enough for a 3-hour class with breaks

const driveClient = () => google.drive({
  version: "v3",
  auth: new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/drive"],
    subject: "admin@curiousteamlearning.com",
  }),
});

const lockName = (fileId) => `recording:${fileId}`;

// Drive has at most one "anyone" permission on a file
const publicPermission = async (drive, fileId) => {
  let pageToken;
  do {
    const { data } = await drive.permissions.list({
      fileId, pageToken, pageSize: 100, supportsAllDrives: true, fields: "nextPageToken, permissions(id, type)",
    });
    const found = (data.permissions || []).find((p) => p.type === "anyone");
    if (found) return found;
    pageToken = data.nextPageToken;
  } while (pageToken);
  return null;
};

/** Opens the video's link for a few hours and returns the address of Google's player. */
const openRecording = (fileId, drive = driveClient()) => withKeyLock(lockName(fileId), async () => {
  const closesAt = new Date(Date.now() + OPEN_FOR);
  const ours = await OpenRecording.findOneAndUpdate({ fileId }, { closesAt }, { returnDocument: "after" });
  const shared = await publicPermission(drive, fileId);

  // No row of ours means the team shared it by hand: leave that as it is
  if (!shared) {
    if (!ours) await OpenRecording.create({ fileId, closesAt });
    // Without this, a copied link could also download the class. It doesn't affect editors.
    await drive.files.update({ fileId, supportsAllDrives: true, requestBody: { copyRequiresWriterPermission: true } })
      .catch((err) => console.error("Recording download could not be switched off:", err.message));
    await drive.permissions.create({
      fileId, supportsAllDrives: true,
      requestBody: { role: "reader", type: "anyone", allowFileDiscovery: false },
    });
  }
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
});

/** Closes every link whose time is over. A link Google fails to close is tried again next time. */
const closeExpiredRecordings = async (drive) => {
  const due = await OpenRecording.find({ closesAt: { $lte: new Date() } }).select("fileId").lean();
  if (!due.length) return 0;
  const client = drive || driveClient();
  let closed = 0;
  for (const { fileId } of due) {
    try {
      await withKeyLock(lockName(fileId), async () => {
        // Someone may have started watching again since the list was read
        const row = await OpenRecording.findOne({ fileId, closesAt: { $lte: new Date() } });
        if (!row) return;
        const shared = await publicPermission(client, fileId);
        if (shared) await client.permissions.delete({ fileId, permissionId: shared.id, supportsAllDrives: true });
        await row.deleteOne();
        closed += 1;
      });
    } catch (err) {
      const gone = Number(err.code || err.response?.status) === 404; // the recording was deleted
      if (gone) await OpenRecording.deleteOne({ fileId });
      else console.error(`Recording link ${fileId} could not be closed, trying again later:`, err.message);
    }
  }
  return closed;
};

module.exports = { openRecording, closeExpiredRecordings, OPEN_FOR };
