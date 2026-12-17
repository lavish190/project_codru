// Time helpers. The server saves every moment as UTC; these show it in the viewer's
// own time zone and turn picker values ("YYYY-MM-DD", "HH:mm") back and forth.

export const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
};

const pad = (n: number) => String(n).padStart(2, "0");

// Local calendar day of a Date as "YYYY-MM-DD" (toISOString() would give the UTC day).
export const localDateKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// "YYYY-MM-DD" -> local midnight (new Date("YYYY-MM-DD") would be UTC midnight).
export const parseDateKey = (key: string): Date => {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

// Local "HH:mm" of a Date, for <input type="time">.
export const localTimeKey = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const minutesOf = (hhmm?: string) => {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};

type ClassLike = { date: string | Date; endDate?: string | Date | null; startTime?: string; endTime?: string };

// End of a class. Older classes have no endDate, so use the length of startTime-endTime.
export const classEndDate = (cls: ClassLike): Date => {
  const start = new Date(cls.date);
  if (cls.endDate) return new Date(cls.endDate);
  const s = minutesOf(cls.startTime);
  const e = minutesOf(cls.endTime);
  const length = s !== null && e !== null && e > s ? e - s : 60;
  return new Date(start.getTime() + length * 60000);
};

export const formatTime = (d: Date, timeZone?: string): string =>
  d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(timeZone ? { timeZone } : {}) });

// Short zone name such as "IST", "EST" or "GMT+4".
export const timeZoneLabel = (d: Date = new Date(), timeZone?: string): string => {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZoneName: "short", ...(timeZone ? { timeZone } : {}) })
      .formatToParts(d)
      .find((p) => p.type === "timeZoneName");
    return part?.value || "";
  } catch {
    return "";
  }
};

// "4:00 PM - 6:00 PM" in the viewer's zone (or `timeZone`, with its label).
export const formatClassTimeRange = (cls: ClassLike, timeZone?: string): string => {
  const start = new Date(cls.date);
  const end = classEndDate(cls);
  const range = `${formatTime(start, timeZone)} - ${formatTime(end, timeZone)}`;
  return timeZone ? `${range} ${timeZoneLabel(start, timeZone)}` : range;
};

export const isValidTimeZone = (tz?: string | null): tz is string => {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

// Offset of `timeZone` from UTC at `date`, in ms.
const zoneOffsetMs = (date: Date, timeZone: string): number => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - date.getTime();
};

// Wall clock "YYYY-MM-DD" + "HH:mm" in another zone -> the real moment (Date).
export const zonedWallClockToDate = (dateKey: string, hhmm: string, timeZone: string): Date | null => {
  const [y, mo, d] = dateKey.slice(0, 10).split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  if (![y, mo, d, h, mi].every(Number.isFinite) || !isValidTimeZone(timeZone)) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ts = guess - zoneOffsetMs(new Date(guess), timeZone);
  ts = guess - zoneOffsetMs(new Date(ts), timeZone); // second pass settles DST edges
  return new Date(ts);
};
