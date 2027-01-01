// ==========================================
// A GOOGLE MEET WITH A LEAD, SET UP FROM "SEND DETAILS" (router/crm.js)
// The team types the time in Indian time. The meeting goes on the company calendar, the parent
// gets its link on WhatsApp, and anyone invited gets Google's own email.
//
// Order matters: the event is made quietly first (no guests), then the WhatsApp message goes out,
// and only then are the guests invited. If WhatsApp refuses, nobody was told anything.
// ==========================================
const moment = require("moment-timezone");
const Event = require("../models/eventSchema");
const User = require("../models/userSchema");
const sendAutoNotification = require("./notify");
const { calendarClient, meetLinkFrom, hasRealMeetLink } = require("./bookingCalendarSync");
const { DEFAULT_TIME_ZONE, isValidTimeZone, zonedDateTime } = require("./timezone");

const LENGTHS = [15, 30, 45, 60, 90];
const MAX_DAYS_AHEAD = 90;
const MAX_PEOPLE = 20;
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;

class MeetingError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const calendarId = () => process.env.GOOGLE_CALENDAR_ID || "primary";

/**
 * "Sat, 2 Jan 2027, 5:00 PM IST", or for a parent abroad their own time first:
 * "Sat, 2 Jan 2027, 3:30 PM Dubai time (5:00 PM IST)". The client shows the same text
 * (client/src/utils/meetingTime.ts).
 */
const meetingTimeText = (date, timeZone) => {
  const ist = moment(date).tz(DEFAULT_TIME_ZONE);
  if (!isValidTimeZone(timeZone) || moment.tz.zone(timeZone).utcOffset(+date) === -330) return ist.format("ddd, D MMM YYYY, h:mm A [IST]");
  const there = moment(date).tz(timeZone);
  const city = timeZone.split("/").pop().replace(/_/g, " ");
  const istPart = ist.format(there.format("YYYY-MM-DD") === ist.format("YYYY-MM-DD") ? "h:mm A" : "ddd, D MMM, h:mm A");
  return `${there.format("ddd, D MMM YYYY, h:mm A")} ${city} time (${istPart} IST)`;
};

// What the team typed -> { date, minutes, timeZone, guests, attendees, users }. Throws MeetingError.
const readMeeting = async ({ at, minutes, timeZone, people } = {}) => {
  const [day, time] = String(at || "").split("T");
  const date = zonedDateTime(day, (time || "").slice(0, 5), DEFAULT_TIME_ZONE)?.toDate();
  if (!date) throw new MeetingError("Please choose the day and time of the meeting.");
  if (date <= new Date()) throw new MeetingError("This time has already passed. Please choose a later one.");
  if (date > new Date(Date.now() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000)) throw new MeetingError(`Please choose a day in the next ${MAX_DAYS_AHEAD} days.`);
  if (!LENGTHS.includes(minutes)) throw new MeetingError("Please choose how long the meeting is.");
  if (!isValidTimeZone(timeZone)) throw new MeetingError("Please choose the parent's time zone.");

  const typed = [...new Set((Array.isArray(people) ? people : []).map((p) => String(p).trim()).filter(Boolean))];
  if (typed.length > MAX_PEOPLE) throw new MeetingError(`Please invite up to ${MAX_PEOPLE} people.`);
  const emails = typed.filter((p) => p.includes("@")).map((p) => p.toLowerCase());
  const wrong = emails.find((e) => !EMAIL.test(e));
  if (wrong) throw new MeetingError(`"${wrong}" doesn't look like an email address.`);
  const usernames = typed.filter((p) => !p.includes("@"));
  // Team members by name; anyone else by email
  const users = usernames.length ? await User.find({ username: { $in: usernames }, isCuTeTeam: true }).select("username email name") : [];
  const unknown = usernames.find((u) => !users.some((x) => x.username === u));
  if (unknown) throw new MeetingError(`${unknown} isn't on the team. Please add their email instead.`);
  return {
    date, minutes, timeZone, users,
    guests: [...users.map((u) => u.username), ...emails],
    attendees: [...new Set([...users.map((u) => u.email?.toLowerCase()).filter(Boolean), ...emails])].map((email) => ({ email })),
  };
};

// The lead's meeting of this kind that is still ahead: sending again moves it and keeps its link
const openMeeting = async (lead, topic) => {
  if (!lead.meeting?.event || lead.meeting.topic !== topic) return null;
  const event = await Event.findOne({ _id: lead.meeting.event, date: { $gt: new Date() } });
  return event?.googleEventId && hasRealMeetLink(event.meetLink) ? event : null;
};

const times = ({ date, minutes }) => ({
  start: { dateTime: date.toISOString(), timeZone: DEFAULT_TIME_ZONE },
  end: { dateTime: new Date(+date + minutes * 60 * 1000).toISOString(), timeZone: DEFAULT_TIME_ZONE },
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A new event without guests, so nobody hears of it yet. Waits for its Meet link.
const createQuietEvent = async (calendar, meeting, title, description) => {
  let event = (await calendar.events.insert({
    calendarId: calendarId(),
    resource: {
      summary: title, description, ...times(meeting),
      conferenceData: { createRequest: { requestId: `lead-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, conferenceSolutionKey: { type: "hangoutsMeet" } } },
    },
    sendUpdates: "none",
    conferenceDataVersion: 1,
  })).data;
  for (let i = 0; i < 4 && !hasRealMeetLink(meetLinkFrom(event)); i++) { // Google can need a moment
    await wait(700);
    event = (await calendar.events.get({ calendarId: calendarId(), eventId: event.id, conferenceDataVersion: 1 })).data;
  }
  return event;
};

const removeEvent = (calendar, eventId) =>
  calendar.events.delete({ calendarId: calendarId(), eventId, sendUpdates: "none" })
    .catch((err) => console.error("[LeadMeeting] Could not remove the unused event:", err.message));

/**
 * Sets up the meeting around `send(meetLink)`, which sends the WhatsApp message.
 * Returns { sent, meeting (for the lead), warning }.
 */
const sendWithMeeting = async ({ app, lead, topic, title, meeting, user, send }) => {
  const calendar = calendarClient();
  if (!calendar) throw new MeetingError("Google Calendar isn't connected, so no meeting link could be made.", 503);
  const description = `Set up in the CuTe app by ${user.name || user.username}.`;
  const existing = await openMeeting(lead, topic);

  let googleEvent = null;
  if (!existing) {
    try {
      googleEvent = await createQuietEvent(calendar, meeting, title, description);
    } catch (err) {
      console.error("[LeadMeeting] Google event failed:", err.message);
      throw new MeetingError("Google couldn't make the meeting. Nothing was sent. Please try again.", 502);
    }
    if (!hasRealMeetLink(meetLinkFrom(googleEvent))) {
      await removeEvent(calendar, googleEvent.id);
      throw new MeetingError("Google didn't give a meeting link. Nothing was sent. Please try again.", 502);
    }
  }
  const eventId = existing?.googleEventId || googleEvent.id;
  const meetLink = existing?.meetLink || meetLinkFrom(googleEvent);

  let sent;
  try {
    sent = await send(meetLink);
  } catch (err) {
    if (googleEvent) await removeEvent(calendar, googleEvent.id);
    throw err;
  }

  // The parent has the link now, so a problem from here on is reported, not rolled back
  let warning = "";
  if (existing || meeting.attendees.length) {
    const patch = () => calendar.events.patch({
      calendarId: calendarId(), eventId, sendUpdates: "all",
      resource: { ...(existing ? { summary: title, ...times(meeting) } : {}), attendees: meeting.attendees },
    });
    try {
      await patch().catch(async () => { await wait(1000); return patch(); });
    } catch (err) {
      console.error("[LeadMeeting] Google update failed:", err.message);
      warning = existing
        ? "The message was sent, but Google Calendar still shows the old time. Please change it there."
        : "The message was sent, but the invitations weren't. Please invite them in Google Calendar.";
    }
  }

  const fields = { title, date: meeting.date, guests: meeting.guests };
  let event;
  if (existing) {
    event = await Event.findByIdAndUpdate(existing._id, { $set: { ...fields, reminderSent: false } }, { returnDocument: "after" });
  } else {
    event = await Event.create({
      ...fields, description, type: "meeting", color: "bg-brand-orange", user: user._id,
      googleEventId: eventId, meetLink, htmlLink: googleEvent.htmlLink,
    });
  }
  const when = meetingTimeText(meeting.date, DEFAULT_TIME_ZONE);
  for (const guest of meeting.users) {
    if (String(guest._id) === String(user._id)) continue;
    await sendAutoNotification(app, guest._id, `📅 ${title}: ${when}`, "schedule", user.username).catch(() => {});
  }
  return { sent, warning, meeting: { event: event._id, topic, minutes: meeting.minutes, timeZone: meeting.timeZone } };
};

// What the lead card shows: { topic, minutes, timeZone, date, meetLink, guests }, or nothing when
// the meeting was deleted from the calendar
const showMeetings = async (leads) => {
  const ids = leads.map((l) => l.meeting?.event).filter(Boolean);
  const events = ids.length ? await Event.find({ _id: { $in: ids } }).select("date meetLink guests").lean() : [];
  const byId = new Map(events.map((e) => [String(e._id), e]));
  for (const lead of leads) {
    if (!lead.meeting) continue;
    const event = byId.get(String(lead.meeting.event));
    if (!event) { delete lead.meeting; continue; }
    const { topic, minutes, timeZone } = lead.meeting;
    lead.meeting = { topic, minutes, timeZone, date: event.date, meetLink: event.meetLink, guests: event.guests };
  }
  return leads;
};

// Other calendar entries that overlap this time. Entries have no saved length: an hour is assumed.
const clashesAt = async ({ at, minutes, lead }) => {
  const [day, time] = String(at || "").split("T");
  const date = zonedDateTime(day, (time || "").slice(0, 5), DEFAULT_TIME_ZONE)?.toDate();
  if (!date) return [];
  const range = { $gt: new Date(+date - 60 * 60 * 1000), $lt: new Date(+date + (LENGTHS.includes(minutes) ? minutes : 30) * 60 * 1000) };
  const events = await Event.find({
    type: { $ne: "task" },
    $or: [{ date: range }, { occurrences: { $elemMatch: range } }],
    ...(lead?.meeting?.event ? { _id: { $ne: lead.meeting.event } } : {}),
  }).select("title date occurrences googleEventId").limit(20).lean();
  const seen = new Set();
  return events.filter((e) => {
    const key = e.googleEventId || String(e._id); // one meeting can be on two people's calendars
    return !seen.has(key) && seen.add(key);
  }).slice(0, 3).map((e) => {
    const start = (e.occurrences || []).find((d) => d > range.$gt && d < range.$lt) || e.date;
    return { title: e.title, time: moment(start).tz(DEFAULT_TIME_ZONE).format("h:mm A") };
  });
};

module.exports = { LENGTHS, MeetingError, meetingTimeText, readMeeting, sendWithMeeting, showMeetings, clashesAt };
