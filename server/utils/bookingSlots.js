// Shared rules for booking a counselor's slot (discovery call, live test, plan review).
// AD10: the slot list and the booking routes must agree on what "taken" means, a slot
// must be a real future time the counselor works, and two parents can't take one slot.
// AD11: booking again replaces the parent's earlier booking of the same kind.
const moment = require("moment-timezone");
const Booking = require("../models/bookingSchema");
const Event = require("../models/eventSchema");
const SlotLock = require("../models/slotLockSchema");
const { calendarClient } = require("./bookingCalendarSync");

// Bookings in these states don't hold their slot
const FREE_STATUSES = ["cancelled", "missed", "no-show"];
const MAX_DAYS_AHEAD = 31; // the slot list shows 30 days

// A valid future slot time, or null
const parseSlotDate = (value, { now = new Date() } = {}) => {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  if (d.getTime() <= now.getTime() + 60 * 1000) return null;
  if (d.getTime() > now.getTime() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000) return null;
  return d;
};

// Older bookings stored the Counselor doc id instead of the counselor's user id
const counselorIdsOf = (counselor, userId) =>
  [userId, counselor?.user?._id || counselor?.user, counselor?._id].filter(Boolean).map(String);

// Does the counselor's weekly hours (or a date override) include this exact start time?
const isCounselorWorkingAt = (counselor, date) => {
  if (!counselor) return false;
  const tz = counselor.timeZone || "Asia/Kolkata";
  const local = moment(date).tz(tz);
  const localDate = local.format("YYYY-MM-DD");
  const localTime = local.format("HH:mm");
  const override = counselor.dateOverrides?.find((o) => o.date === localDate);
  if (override) return (override.slots || []).includes(localTime);
  const baseDay = counselor.baseAvailability?.find((b) => b.dayOfWeek === local.day());
  return !!baseDay && (baseDay.slots || []).includes(localTime);
};

const isSlotTaken = async (counselorIds, date) =>
  !!(await Booking.exists({
    counselor: { $in: [...new Set(counselorIds.map(String))] },
    date,
    status: { $nin: FREE_STATUSES },
  }));

/**
 * Runs fn() while holding the lock for (counselor, date). Returns { locked: false } if
 * another booking for that slot is in progress, else { locked: true, result }.
 */
const withSlotLock = async (counselorId, date, fn) => {
  try {
    await SlotLock.create({ counselor: counselorId, date });
  } catch (err) {
    if (err && err.code === 11000) return { locked: false };
    throw err;
  }
  try {
    return { locked: true, result: await fn() };
  } finally {
    await SlotLock.deleteOne({ counselor: counselorId, date }).catch(() => {});
  }
};

/**
 * Cancels a booking: status "cancelled", Google event removed (Google tells the guests),
 * and the counselor's platform calendar entry deleted. Never throws.
 */
const cancelBooking = async (booking, { calendar } = {}) => {
  if (!booking) return;
  try {
    await Booking.updateOne(
      { _id: booking._id },
      { $set: { status: "cancelled" }, $unset: { calendarRetry: 1 } }
    );
    if (booking.googleEventId) {
      const cal = calendar === undefined ? calendarClient() : calendar;
      if (cal) {
        try {
          await cal.events.delete({
            calendarId: process.env.GOOGLE_CALENDAR_ID || "primary",
            eventId: booking.googleEventId,
            sendUpdates: "all",
          });
        } catch (gErr) {
          const code = gErr?.code || gErr?.response?.status;
          if (code !== 404 && code !== 410) console.error("Cancel booking: Google delete failed:", gErr.message);
        }
      }
      await Event.deleteMany({ googleEventId: booking.googleEventId });
    } else {
      await Event.deleteMany({ user: booking.counselor, date: booking.date, type: "meeting" });
    }
  } catch (err) {
    console.error("Cancel booking failed:", err.message);
  }
};

// The parent's other active, upcoming bookings of this kind (to be replaced)
const activeBookingsOfType = (parentId, type, { now = new Date() } = {}) =>
  Booking.find({ parent: parentId, type, status: "scheduled", date: { $gt: now } });

module.exports = {
  FREE_STATUSES,
  parseSlotDate,
  counselorIdsOf,
  isCounselorWorkingAt,
  isSlotTaken,
  withSlotLock,
  cancelBooking,
  activeBookingsOfType,
};
