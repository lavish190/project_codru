// Google attaches a Meet recording to the calendar event of the class it belongs to.
// Our own events only hold files someone saved on them, so the two lists are joined here.

const baseId = (id) => String(id || "").split("_")[0]; // drops the time part of a repeated class

const isVideo = (att) => String(att?.mimeType || "").startsWith("video/");

const plain = ({ title, fileUrl, fileId, mimeType }) => ({ title, fileUrl, fileId, mimeType });

// Only classes get Google's files, and only the videos: call recordings (type "meeting")
// and Gemini's own notes stay out of what families see.
const classAttachments = (event, googleEvent) => {
  const saved = (event.attachments || []).map(plain);
  if (event.type !== "class") return saved;
  const known = new Set(saved.map((a) => a.fileId || a.fileUrl));
  const recorded = (googleEvent?.attachments || []).filter((a) => isVideo(a) && !known.has(a.fileId || a.fileUrl));
  return [...saved, ...recorded.map(plain)];
};

// The rows of a parent's "Class Recordings" list for one saved event. A repeated class is a
// single event in our database, so it becomes one row for each class that has started.
const recordingRows = (event, googleEvents, now = new Date()) => {
  const own = { id: event._id, title: event.title, date: event.date, type: event.type, attachments: (event.attachments || []).map(plain) };
  if (event.type !== "class" || !event.googleEventId) return [own];

  const held = (googleEvents || []).filter((g) =>
    baseId(g.id) === event.googleEventId && g.status !== "cancelled" && new Date(g.date) <= now);
  if (held.length === 0) return [own];

  const rows = held.map((g) => ({
    id: g.id,
    googleEventId: g.id,
    title: event.title,
    date: g.date,
    type: event.type,
    attachments: classAttachments({ type: event.type, attachments: [] }, g),
  }));
  // Files saved on the event itself belong to all its classes: list them once
  return own.attachments.length ? [own, ...rows] : rows;
};

module.exports = { baseId, classAttachments, recordingRows };
