// One place for time zone handling.
// Rule: every moment in time is saved in MongoDB as a UTC Date. Wall-clock input
// ("2026-12-18" + "16:00") is turned into UTC using the time zone of the person who
// typed it. The browser sends its IANA zone (e.g. "America/New_York") in the
// X-Timezone header on every API call (client utils/apiAuth.ts); the server keeps the
// last one seen on the user (User.timeZone) so emails and reminders sent without a
// request can still show the reader's own time.
const moment = require("moment-timezone");

const DEFAULT_TIME_ZONE = "Asia/Kolkata";

const isValidTimeZone = (tz) =>
  typeof tz === "string" && tz.length <= 64 && moment.tz.zone(tz) !== null;

// First valid zone from the list, else the default.
const pickTimeZone = (...candidates) => candidates.find(isValidTimeZone) || DEFAULT_TIME_ZONE;

// Zone the browser sent with this request, or null.
const requestTimeZone = (req) => {
  const tz = req?.headers?.["x-timezone"];
  return isValidTimeZone(tz) ? tz : null;
};

// "YYYY-MM-DD" + "HH:mm" in `tz` -> moment (UTC-safe). Returns null when invalid.
const zonedDateTime = (dateStr, timeStr, tz) => {
  if (typeof dateStr !== "string" || typeof timeStr !== "string") return null;
  const day = dateStr.slice(0, 10);
  const m = moment.tz(`${day} ${timeStr}`, "YYYY-MM-DD HH:mm", true, pickTimeZone(tz));
  return m.isValid() ? m : null;
};

// "YYYY-MM-DD" in `tz` -> start of that day as a moment. Returns null when invalid.
const zonedDay = (dateStr, tz) => {
  if (typeof dateStr !== "string") return null;
  const m = moment.tz(dateStr.slice(0, 10), "YYYY-MM-DD", true, pickTimeZone(tz));
  return m.isValid() ? m : null;
};

const startOfTodayIn = (tz) => moment().tz(pickTimeZone(tz)).startOf("day");

// e.g. "Fri, 18 Dec 2026" / "4:00 PM IST". Zones without a short name show as "+04".
const formatDateIn = (date, tz) => moment(date).tz(pickTimeZone(tz)).format("ddd, D MMM YYYY");
const formatTimeIn = (date, tz) => moment(date).tz(pickTimeZone(tz)).format("h:mm A z");
const formatTimeRangeIn = (start, end, tz) => {
  const zone = pickTimeZone(tz);
  return `${moment(start).tz(zone).format("h:mm A")} - ${moment(end).tz(zone).format("h:mm A z")}`;
};

module.exports = {
  DEFAULT_TIME_ZONE,
  isValidTimeZone,
  pickTimeZone,
  requestTimeZone,
  zonedDateTime,
  zonedDay,
  startOfTodayIn,
  formatDateIn,
  formatTimeIn,
  formatTimeRangeIn,
};
