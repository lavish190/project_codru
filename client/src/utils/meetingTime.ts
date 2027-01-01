// Meeting times with a parent. The team always types Indian time; a parent abroad also gets their own.

export const INDIA = "Asia/Kolkata";

// Country code of the phone number -> time zones there. With more than one, the team has to ask.
const ZONES: [string, string[]][] = [
  ["1", ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto", "America/Vancouver"]],
  ["44", ["Europe/London"]], ["353", ["Europe/Dublin"]], ["33", ["Europe/Paris"]], ["49", ["Europe/Berlin"]], ["31", ["Europe/Amsterdam"]],
  ["971", ["Asia/Dubai"]], ["966", ["Asia/Riyadh"]], ["974", ["Asia/Qatar"]], ["965", ["Asia/Kuwait"]], ["973", ["Asia/Bahrain"]], ["968", ["Asia/Muscat"]],
  ["65", ["Asia/Singapore"]], ["60", ["Asia/Kuala_Lumpur"]], ["852", ["Asia/Hong_Kong"]], ["81", ["Asia/Tokyo"]],
  ["977", ["Asia/Kathmandu"]], ["880", ["Asia/Dhaka"]],
  ["61", ["Australia/Sydney", "Australia/Brisbane", "Australia/Adelaide", "Australia/Perth"]], ["64", ["Pacific/Auckland"]],
  ["27", ["Africa/Johannesburg"]], ["254", ["Africa/Nairobi"]],
];
export const ALL_ZONES = ZONES.flatMap(([, zones]) => zones);
export const cityOf = (zone: string) => zone.split("/").pop()!.replace(/_/g, " ");

/** The parent's time zone from a full number ("+9715..."); "" when the team has to choose it */
export const zoneOfPhone = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  if (!phone.startsWith("+") || digits.startsWith("91")) return INDIA;
  const zones = ZONES.filter(([code]) => digits.startsWith(code)).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
  return zones?.length === 1 ? zones[0] : "";
};

/** "2027-01-02T17:00", typed as Indian time on any device -> that moment */
export const fromIndianTime = (typed: string) => {
  const date = new Date(`${typed.slice(0, 16)}:00+05:30`);
  return typed && !isNaN(+date) ? date : null;
};
/** That moment -> what the day and time box shows, in Indian time */
export const toIndianTime = (date: Date) => new Date(+date + 330 * 60000).toISOString().slice(0, 16);

const partsIn = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(date);
  const of = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return { day: `${of("weekday")}, ${of("day")} ${of("month")}`, year: of("year"), time: `${of("hour")}:${of("minute")} ${of("dayPeriod")}` };
};

/** Same text as the server puts in the message (server/utils/leadMeeting.js) */
export const meetingTimeText = (date: Date, timeZone = INDIA) => {
  const india = partsIn(date, INDIA);
  const there = partsIn(date, timeZone || INDIA);
  if (there.day === india.day && there.time === india.time) return `${india.day} ${india.year}, ${india.time} IST`;
  return `${there.day} ${there.year}, ${there.time} ${cityOf(timeZone)} time (${there.day === india.day ? "" : `${india.day}, `}${india.time} IST)`;
};
