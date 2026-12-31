// ==========================================
// WHATSAPP: "YOUR CALL IS BOOKED"
// Sent once per discovery call, next to our email and Google's invite, only to parents who
// ticked the WhatsApp box on the booking form (WhatsApp requires that permission).
//
// Needs an approved template in WhatsApp Manager (category Utility, language English):
//   name    discovery_call_booked
//   body    {{1}} first name, {{2}} date and time, {{3}} who the call is with
//   button  Visit website, dynamic: https://meet.google.com/{{1}}
//
// Env: BOOKING_WHATSAPP_ENABLED=true once Meta has approved it (off by default).
// While off, the form doesn't show the box and nothing is sent.
// ==========================================
const Booking = require("../models/bookingSchema");
const User = require("../models/userSchema");
const { sendWhatsAppTemplate } = require("./whatsappSender");
const { normalizePhone } = require("./phone");
const { formatDateIn, formatTimeIn } = require("./timezone");

const TEMPLATE_NAME = "discovery_call_booked";
const MAX_PER_DAY = 3; // per parent, so moving a call again and again can't flood a number
const DAY = 24 * 60 * 60 * 1000;
const INDIA_ZONES = ["Asia/Kolkata", "Asia/Calcutta"];

const isBookingWhatsAppOn = () => process.env.BOOKING_WHATSAPP_ENABLED === "true";

// The number to message, or "" when we'd have to guess the country: a 10-digit number typed
// abroad could belong to a stranger in India.
const bookingWhatsAppNumber = (raw, timeZone) => {
  const text = String(raw || "").trim();
  const digits = text.replace(/\D/g, "");
  const hasCountryCode = text.startsWith("+") || digits.startsWith("00") || /^91[6-9]\d{9}$/.test(digits);
  if (!hasCountryCode && !INDIA_ZONES.includes(timeZone)) return "";
  // "+" numbers are already complete; normalizePhone would add 91 to a short foreign one
  const number = text.startsWith("+") ? digits : normalizePhone(text);
  if (number.startsWith("91")) return /^91[6-9]\d{9}$/.test(number) ? number : "";
  return hasCountryCode && /^[1-9]\d{7,14}$/.test(number) ? number : "";
};

// Typed by the visitor, so only a plain first name goes into the message
const firstName = (name) =>
  String(name || "").trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’-]/gu, "").slice(0, 30) || "there";

const meetCodeOf = (link) =>
  String(link || "").match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i)?.[1] || "";

/**
 * Sends the message if this booking wants one, has a real Meet link and hasn't had one yet.
 * Called right after booking, and by the calendar sync job when Google's link comes late.
 * Never throws. Returns true when WhatsApp accepted the message.
 */
const sendBookingWhatsApp = async (app, bookingId) => {
  if (!isBookingWhatsAppOn()) return false;
  try {
    const booking = await Booking.findOne({
      _id: bookingId, status: "scheduled", date: { $gt: new Date() },
      "whatsapp.to": { $exists: true }, "whatsapp.triedAt": null,
    }).lean();
    const meetCode = meetCodeOf(booking?.meetLink);
    if (!meetCode) return false;

    const sentToday = await Booking.countDocuments({
      parent: booking.parent, "whatsapp.triedAt": { $gte: new Date(Date.now() - DAY) },
    });
    if (sentToday >= MAX_PER_DAY) return false;

    // Claimed first, so the booking and the sync job can't both send it
    const claimed = await Booking.updateOne(
      { _id: booking._id, "whatsapp.triedAt": null },
      { $set: { "whatsapp.triedAt": new Date() } }
    );
    if (claimed.modifiedCount === 0) return false;

    const { to, name, timeZone } = booking.whatsapp;
    const counselor = await User.findById(booking.counselor).select("name").lean();
    await sendWhatsAppTemplate({
      app,
      to,
      templateName: TEMPLATE_NAME,
      variables: [
        firstName(name),
        `${formatDateIn(booking.date, timeZone)}, ${formatTimeIn(booking.date, timeZone)}`,
        counselor?.name || "our team",
      ],
      buttonUrlSuffix: meetCode,
      senderName: "Booking confirmation",
      contactName: name,
    });
    return true;
  } catch (err) {
    console.error(`Booking WhatsApp failed for ${bookingId}:`, JSON.stringify(err.response?.data?.error || err.message).slice(0, 500));
    return false;
  }
};

module.exports = { TEMPLATE_NAME, isBookingWhatsAppOn, bookingWhatsAppNumber, sendBookingWhatsApp, firstName };
