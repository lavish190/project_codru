// AD9 follow-up: keeps booking Meet links in step with the company Google Calendar.
// All meetings live on our own Workspace calendar (service account acting as admin@);
// families and counselors are only guests, so no user's Google access is needed.
//
// For upcoming bookings that still show the plain "https://meet.google.com" fallback:
//  1. Google created the event but the Meet link wasn't ready yet -> read the event and
//     copy the real link onto the booking and its platform calendar event.
//  2. Google failed at booking time (no event) -> create the event now from the saved
//     details (Google emails the invite) and copy the link back. Up to MAX_ATTEMPTS tries.
const { google } = require("googleapis");
const Booking = require("../models/bookingSchema");
const Event = require("../models/eventSchema");
const sendAutoNotification = require("./notify");
const { sendBookingWhatsApp } = require("./bookingWhatsApp");

const FALLBACK_LINK = "https://meet.google.com";
const MAX_ATTEMPTS = 10;
const DEFAULT_LENGTH_MS = 30 * 60 * 1000;

const hasRealMeetLink = (link) => /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i.test(String(link || ""));

const meetLinkFrom = (event) =>
  event?.hangoutLink ||
  event?.conferenceData?.entryPoints?.find((ep) => ep.entryPointType === "video")?.uri ||
  null;

const calendarClient = () => {
  if (!process.env.GOOGLE_CLIENT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) return null;
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/calendar"],
    subject: "admin@curiousteamlearning.com",
  });
  return google.calendar({ version: "v3", auth });
};

const syncBookingMeetLinks = async (app, { calendar = calendarClient(), limit = 20 } = {}) => {
  if (!calendar) return { checked: 0, linked: 0, created: 0 };
  const calendarId = process.env.GOOGLE_CALENDAR_ID || "primary";
  const now = Date.now();

  const bookings = await Booking.find({
    status: "scheduled",
    date: { $gte: new Date(now - 60 * 60 * 1000) }, // upcoming, or started within the hour
    $and: [
      { $or: [{ meetLink: FALLBACK_LINK }, { meetLink: { $in: [null, ""] } }, { meetLink: { $exists: false } }] },
      // only bookings we can act on: a Google event to read, or saved details to retry
      { $or: [
        { googleEventId: { $nin: [null, ""] } },
        { "calendarRetry.summary": { $exists: true }, "calendarRetry.attempts": { $lt: MAX_ATTEMPTS } },
      ] },
    ],
  }).sort({ date: 1 }).limit(limit);

  let linked = 0;
  let created = 0;
  for (const booking of bookings) {
    try {
      let event = null;
      let createdNow = false;

      if (booking.googleEventId) {
        event = (await calendar.events.get({ calendarId, eventId: booking.googleEventId, conferenceDataVersion: 1 })).data;
      } else if (booking.calendarRetry?.summary && (booking.calendarRetry.attempts || 0) < MAX_ATTEMPTS) {
        const start = new Date(booking.date);
        const end = booking.endDate ? new Date(booking.endDate) : new Date(start.getTime() + DEFAULT_LENGTH_MS);
        event = (await calendar.events.insert({
          calendarId,
          resource: {
            summary: booking.calendarRetry.summary,
            description: booking.calendarRetry.description || undefined,
            start: { dateTime: start.toISOString() },
            end: { dateTime: end.toISOString() },
            attendees: (booking.calendarRetry.attendees || []).map((email) => ({ email })),
            conferenceData: { createRequest: { requestId: `booking-${booking._id}-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } },
          },
          sendUpdates: "all", // Google emails the invite to the guests
          conferenceDataVersion: 1,
        })).data;
        createdNow = true;
        created++;
      } else {
        continue; // nothing to retry (old booking without saved details, or too many tries)
      }

      const link = meetLinkFrom(event);
      const update = { googleEventId: event.id, htmlLink: event.htmlLink };
      if (link) update.meetLink = link;
      if (createdNow) update["calendarRetry.attempts"] = 0;
      await Booking.updateOne({ _id: booking._id }, { $set: update });

      // Platform calendar event: matched by Google id, or (when Google failed) by counselor + time
      await Event.updateMany(
        { $or: [{ googleEventId: event.id }, { googleEventId: null, user: booking.counselor, date: booking.date }] },
        { $set: { googleEventId: event.id, htmlLink: event.htmlLink, ...(link ? { meetLink: link } : {}) } }
      );

      if (link) {
        linked++;
        await sendBookingWhatsApp(app, booking._id); // waited for this link
      }
      if (createdNow && app && booking.parent) {
        await sendAutoNotification(
          app, booking.parent,
          `📅 Your meeting "${booking.title || "call"}" is now in Google Calendar. Check your email for the invite and Meet link.`,
          "homeschool-application", "System"
        ).catch(() => {});
      }
    } catch (err) {
      if (!booking.googleEventId) {
        await Booking.updateOne(
          { _id: booking._id },
          { $inc: { "calendarRetry.attempts": 1 }, $set: { "calendarRetry.lastError": String(err.message || err).slice(0, 300) } }
        ).catch(() => {});
      }
      console.error(`Booking calendar sync failed for ${booking._id}:`, err.message || err);
    }
  }
  return { checked: bookings.length, linked, created };
};

module.exports = { syncBookingMeetLinks, hasRealMeetLink, meetLinkFrom, calendarClient, FALLBACK_LINK };
