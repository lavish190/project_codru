const express = require("express");
const router = express.Router();
const moment = require("moment-timezone");
const multer = require("multer");
const { Readable } = require("stream");
const { google } = require("googleapis");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");

// Import Mongoose Models
const User = require("../models/userSchema");
const Counselor = require("../models/counselorSchema"); 
const Booking = require("../models/bookingSchema");    
const Event = require("../models/eventSchema");       
const OTP = require("../models/otpSchema");
const { CODE_MINUTES } = OTP;
const { newCode, markEmailVerified, checkOtp, emailVerifiedKey } = require("../utils/otp");
const jwt = require("jsonwebtoken");
const { userFromLoginToken } = require("../utils/authTokens");
const { signIn } = require("../utils/signIn");
const { agreedNow } = require("../utils/consent");
const slots = require("../utils/bookingSlots");
const { calendarClient, hasRealMeetLink } = require("../utils/bookingCalendarSync");           
const { recordingRows } = require("../utils/classRecordings");
const Admission = require("../models/Admission");
const Assessment = require("../models/Assessment"); 
const ConnectionRequest = require("../models/connectionRequestSchema");
const HomeschoolPlan = require("../models/HomeschoolPlan");
const { markDiscoveryCallBooked, linkCallFormToCrm } = require("../utils/leadSync");
const requireCounselor = require("../middleware/requireCounselor");
const { isVerifiedTeacher } = require("../middleware/requireRole");
const { DEFAULT_MAX_SCHOLARSHIP, clampScholarship } = require("../config/pricing");
const tzUtil = require("../utils/timezone");

const welcomeTemplate = require("../utils/welcomeTemplate"); // For consistent welcome emails
const { discoveryCallTemplate, discoveryCallSubject } = require("../utils/discoveryCallTemplate");
const { isBookingWhatsAppOn, bookingWhatsAppNumber, sendBookingWhatsApp } = require("../utils/bookingWhatsApp");
const transporter = require('../utils/transporter'); // Adjust the path if needed

// Import Middleware & Helpers
const authenticate = require("../middleware/authenticate"); 
const sendAutoNotification = require("../utils/notify"); 
const { hiddenTestAccountIds } = require("../utils/testAccounts");

const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

// ==========================================
// DRIVE SHARING: children's documents are never "anyone with the link".
// Each file is shared (view only) with the parent, active counselors and admins.
// A grant that Google refuses (e.g. an email with no Google account) is skipped.
// ==========================================
const shareAdmissionFile = async (drive, fileId, parentEmail) => {
  const counselors = await Counselor.find({ isActive: true }).select("user").lean();
  const staff = await User.find({
    $or: [{ isAdmin: true }, { _id: { $in: counselors.map((c) => c.user) } }],
  }).select("email").lean();

  const emails = new Set(
    [parentEmail, ...staff.map((u) => u.email)]
      .filter(Boolean)
      .map((e) => String(e).toLowerCase().trim())
  );

  for (const emailAddress of emails) {
    try {
      await drive.permissions.create({
        fileId,
        sendNotificationEmail: false,
        requestBody: { role: "reader", type: "user", emailAddress },
      });
    } catch (err) {
      console.warn(`Drive share skipped for ${emailAddress}: ${err.message}`);
    }
  }
};

// 🔒 Every /api/counselor/* route is for admins and active counselors only.
// Without this, any logged-in parent could edit admissions (e.g. their own
// scholarship %) by calling these endpoints directly.
router.use("/api/counselor", authenticate, requireCounselor);

// AD17: a malformed id is a missing record (404), not a server error
router.param("admissionId", (req, res, next, id) =>
  mongoose.isValidObjectId(id) ? next() : res.status(404).json({ error: "Admission not found." })
);
router.param("classId", (req, res, next, id) =>
  mongoose.isValidObjectId(id) ? next() : res.status(404).json({ error: "Class not found." })
);

// ==========================================
// 1. COUNSELOR: GET OWN SCHEDULE & BOOKINGS
// ==========================================
router.get("/api/counselor/schedule", authenticate, async (req, res) => {
  try {
    const counselor = await Counselor.findOne({ user: req.user._id });
    if (!counselor) return res.status(403).json({ error: "Not a counselor." });

    const upcomingBookings = await Booking.find({ 
      counselor: counselor.user, 
      date: { $gte: tzUtil.startOfTodayIn(counselor.timeZone).toDate() },
      status: { $ne: "cancelled" }
    });

    const bookedSlotsMap = {};
    upcomingBookings.forEach(b => {
      const localMoment = moment(b.date).tz(counselor.timeZone || "Asia/Kolkata");
      const localDateStr = localMoment.format("YYYY-MM-DD");
      const localTimeStr = localMoment.format("HH:mm");

      if (!bookedSlotsMap[localDateStr]) bookedSlotsMap[localDateStr] = [];
      bookedSlotsMap[localDateStr].push(localTimeStr); 
    });

    const responseData = counselor.toObject();
    responseData.bookedSlots = bookedSlotsMap; 

    res.status(200).json(responseData);
  } catch (error) {
    console.error("Schedule fetch error:", error);
    res.status(500).json({ error: "Failed to fetch schedule." });
  }
});

// ==========================================
// COUNSELOR: UPDATE OWN SCHEDULE & AVAILABILITY
// ==========================================
router.put("/api/counselor/schedule", authenticate, async (req, res) => {
  try {
    const { timeZone, baseAvailability, dateOverrides } = req.body;

    const counselor = await Counselor.findOne({ user: req.user._id });
    if (!counselor) {
      return res.status(403).json({ error: "Not a counselor." });
    }

    // Update availability fields
    if (timeZone !== undefined) counselor.timeZone = timeZone;
    if (baseAvailability !== undefined) counselor.baseAvailability = baseAvailability;
    if (dateOverrides !== undefined) counselor.dateOverrides = dateOverrides;

    await counselor.save();

    res.status(200).json({ 
      message: "Schedule updated successfully!", 
      counselor 
    });
  } catch (error) {
    console.error("Schedule update error:", error);
    res.status(500).json({ error: "Failed to update schedule." });
  }
});

// ==========================================
// SHARED: BOOK ONE COUNSELOR SLOT (AD10 / AD11)
// ==========================================
// Optional login for public routes: the user, or null (never rejects)
const optionalUser = async (req) => {
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) return null;
    return await userFromLoginToken(header.split(" ")[1], User, "_id username");
  } catch {
    return null;
  }
};

const FALLBACK_MEET_LINK = "https://meet.google.com";
const DISCOVERY_CALL_MINUTES = 30;

/**
 * Books the first free slot among `candidates` ({ counselorDoc, user }) at `date`:
 * the counselor must work at that time, the slot must be free, and a short lock
 * stops two parents taking it at once. Then creates the Google event (Google emails the
 * invites), the counselor's platform calendar entry, and cancels the parent's earlier
 * upcoming bookings of the same type (a new booking = a reschedule).
 * Returns { booking, user } or null when no candidate is free.
 */
const bookCounselorSlot = async ({ parentId, candidates, date, lengthMinutes, type, title, summary, description, parentEmail, guests, eventColor, reminderMinutes, skipWorkingCheck = false }) => {
  const endDate = new Date(date.getTime() + lengthMinutes * 60 * 1000);
  let booking = null;
  let chosen = null;

  for (const candidate of candidates) {
    if (!candidate.user) continue;
    if (!skipWorkingCheck && candidate.counselorDoc && !slots.isCounselorWorkingAt(candidate.counselorDoc, date)) continue;
    const ids = slots.counselorIdsOf(candidate.counselorDoc, candidate.user._id);
    if (await slots.isSlotTaken(ids, date)) continue;

    const attendees = [parentEmail, candidate.user.email].filter(Boolean);
    const lock = await slots.withSlotLock(candidate.user._id, date, async () => {
      if (await slots.isSlotTaken(ids, date)) return null; // re-check while holding the lock
      return Booking.create({
        parent: parentId,
        counselor: candidate.user._id,
        date,
        endDate,
        time: moment(date).tz("Asia/Kolkata").format("HH:mm"),
        title,
        description,
        meetLink: FALLBACK_MEET_LINK,
        status: "scheduled",
        type,
        // Kept until Google has the event, so the sync job can retry (AD9)
        calendarRetry: { summary: summary(candidate.user), description, attendees },
      });
    });
    if (lock.locked && lock.result) {
      booking = lock.result;
      chosen = candidate;
      break;
    }
  }
  if (!booking) return null;

  // Google Calendar (company calendar; parent and counselor are guests)
  try {
    const calendar = calendarClient();
    if (calendar) {
      const googleRes = await calendar.events.insert({
        calendarId: process.env.GOOGLE_CALENDAR_ID || "primary",
        resource: {
          summary: summary(chosen.user),
          description,
          start: { dateTime: date.toISOString(), timeZone: "Asia/Kolkata" },
          end: { dateTime: endDate.toISOString(), timeZone: "Asia/Kolkata" },
          attendees: booking.calendarRetry.attendees.map((email) => ({ email })),
          conferenceData: { createRequest: { requestId: Math.random().toString(36).substring(7), conferenceSolutionKey: { type: "hangoutsMeet" } } },
        },
        sendUpdates: "all",
        conferenceDataVersion: 1,
      });
      booking.meetLink = googleRes.data.hangoutLink || FALLBACK_MEET_LINK;
      booking.googleEventId = googleRes.data.id;
      booking.htmlLink = googleRes.data.htmlLink;
      booking.calendarRetry = undefined;
      await booking.save();
    }
  } catch (gErr) {
    console.error(`Google Calendar insert failed for ${type} (sync job will retry):`, gErr.message || gErr);
  }

  await Event.create({
    title,
    date,
    type: "meeting",
    color: eventColor,
    ...(reminderMinutes ? { reminderMinutes } : {}),
    user: chosen.user._id,
    googleEventId: booking.googleEventId,
    meetLink: booking.meetLink,
    htmlLink: booking.htmlLink,
    guests,
  });

  // AD11: the new booking replaces the parent's earlier upcoming one(s) of this type
  const older = await Booking.find({ parent: parentId, type, status: "scheduled", _id: { $ne: booking._id }, date: { $gt: new Date() } });
  for (const old of older) await slots.cancelBooking(old);

  return { booking, user: chosen.user };
};

// ==========================================
// 2. PUBLIC: GET ALL AVAILABLE SLOTS (SMART FILTER)
// ==========================================
router.get("/api/available-slots", async (req, res) => {
  try {
    // After the discovery call a family books with its own counselor, so a logged-in
    // parent past Stage 1 sees only that counselor's free times (matches the booking checks).
    let counselorQuery = { isActive: true };
    const viewer = await optionalUser(req);
    if (viewer) {
      const adm = await Admission.findOne({ parent: viewer._id }).select("assignedCounselor admissionStage").lean();
      if (adm?.assignedCounselor && adm.admissionStage >= 2) counselorQuery = { user: adm.assignedCounselor };
    }
    const activeCounselors = await Counselor.find(counselorQuery);
    
    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    
    const existingBookings = await Booking.find({
      date: { $gte: now,$lte: thirtyDaysFromNow },
      status: { $nin: slots.FREE_STATUSES }
    });
    const globalAvailableSlots = new Set();
    const nowUTC = moment.utc();

    for (let i = 0; i <= 30; i++) {
      activeCounselors.forEach(counselor => {
        const tz = counselor.timeZone || "Asia/Kolkata";
        const targetCounselorDate = moment().tz(tz).add(i, 'days');
        const localDateStr = targetCounselorDate.format("YYYY-MM-DD");
        const localDayOfWeek = targetCounselorDate.day();

        let availableTimeStrings = [];

        const override = counselor.dateOverrides?.find(o => o.date === localDateStr);
        if (override) {
          availableTimeStrings = override.slots; 
        } else {
          const baseDay = counselor.baseAvailability?.find(b => b.dayOfWeek === localDayOfWeek);
          if (baseDay) availableTimeStrings = baseDay.slots;
        }

        availableTimeStrings.forEach(timeStr => {
          const [hours, minutes] = timeStr.split(':');
          const localMoment = moment.tz(`${localDateStr} ${hours}:${minutes}`, "YYYY-MM-DD HH:mm", tz);
          
          if (localMoment.isAfter(nowUTC)) {
            const utcDate = localMoment.toDate();

            // 🚨 THE FIX: Check BOTH the Counselor ID and the underlying User ID to catch legacy database entries!
            const isBooked = existingBookings.some(booking => {
              const bookingCounselorId = booking.counselor.toString();
              return (
                bookingCounselorId === counselor.user.toString() || 
                bookingCounselorId === counselor._id.toString()
              ) && booking.date.getTime() === utcDate.getTime();
            });

            if (!isBooked) {
              globalAvailableSlots.add(utcDate.toISOString());
            }
          }
        });
      });
    }

    const sortedSlots = Array.from(globalAvailableSlots).sort();
    res.status(200).json(sortedSlots);

  } catch (error) {
    console.error("Error generating slots:", error);
    res.status(500).json({ error: "Failed to generate slots" });
  }
});

// ==========================================
// 3. START ADMISSION (GENERATE OTP)
// ==========================================
// AD18: the answer is the same whether or not the email has an account. The parent
// proves the email with the code first (/api/verify-admission-otp), and only then
// learns whether to log in or create a password.
router.post("/api/start-admission", async (req, res) => {
  try {
    const { parentName, email, phone, childAge, currentSchooling, selectedSlotObj } = req.body;

    if (!email || !parentName || !phone) {
      return res.status(400).json({ error: "Missing required fields." });
    }

    const cleanEmail = String(email).toLowerCase().trim();

    const generatedOtp = await newCode(cleanEmail);

    // Into the Pipeline already now: many parents stop at the code, and then the team can
    // still call them. Booking the call moves the lead on.
    linkCallFormToCrm({ name: parentName, phone, email: cleanEmail, childAge, schooling: currentSchooling, date: selectedSlotObj })
      .catch((err) => console.error("CRM call form failed:", err.message));

    if (transporter) {
      const mailOptions = {
        from: process.env.EMAIL,
        to: cleanEmail,
        // The code comes first, so it can be read in the phone's notification
        subject: `${generatedOtp} is your code to book the call with CuTe Learning`,
        html: `<div style="font-family: Arial; padding: 20px;">
                 <h2>Welcome to CuTe Learning!</h2>
                 <p>Your verification code to schedule the discovery call is: <strong style="font-size: 20px; letter-spacing: 2px;">${generatedOtp}</strong></p>
                 <p>It works for ${CODE_MINUTES} minutes. Enter it on the page where you picked your time.</p>
               </div>`,
      };
      transporter.sendMail(mailOptions, (error) => {
        if (!error) return;
        console.error("Error sending Admission OTP:", error);
        // The page is already waiting for the code, so let it say that none is coming
        OTP.updateOne({ email: cleanEmail, otp: generatedOtp }, { undelivered: true }).catch(() => {});
      });
    } else {
        console.error("Transporter is not defined! Check your import.");
    }

    res.status(200).json({ success: true });

  } catch (error) {
    console.error("Admission Start Error:", error);
    res.status(500).json({ error: "Server error starting admission." });
  }
});

// ==========================================
// 3b. VERIFY ADMISSION CODE (LOG IN, OR ALLOW SIGN-UP)
// ==========================================
// Existing account -> logged in. New email -> marked verified for 30 minutes so /register
// creates the account as email-verified.
router.post("/api/verify-admission-otp", async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) return res.status(400).json({ error: "Email and code are required." });
    const cleanEmail = String(email).toLowerCase().trim();

    const check = await checkOtp(cleanEmail, otp);
    if (!check.ok) return res.status(401).json({ error: check.message });

    const user = await User.findOne({ email: cleanEmail }).select("_id name email username role isAdmin isBanned tokenVersion timeZone");
    if (user) {
      if (user.isBanned) return res.status(403).json({ error: "This account has been suspended. Please contact support." });
      const token = await signIn(req, user, { method: "code", days: 7 });
      return res.status(200).json({ needsAccount: false, token });
    }

    await markEmailVerified(cleanEmail);
    res.status(200).json({ needsAccount: true });
  } catch (error) {
    console.error("Verify admission code error:", error);
    res.status(500).json({ error: "Server error." });
  }
});

// Does the booking form offer the call details on WhatsApp?
router.get("/api/booking-options", (req, res) => res.json({ whatsapp: isBookingWhatsAppOn() }));

// ==========================================
// 4. CONFIRM DISCOVERY CALL (STAGE 1 BOOKING)
// ==========================================
router.post("/api/confirm-discovery-call", authenticate, async (req, res) => {
  try {
    const { date, description, title, parentName, phone, email, childAge, currentSchooling, whatsappOk } = req.body; 
    const meetingDateUTC = slots.parseSlotDate(date);
    if (!meetingDateUTC) {
      return res.status(400).json({ error: "Please pick a valid time in the next 30 days." });
    }

    // Past Stage 1 the discovery call is done; booking another must not reset the admission
    const currentAdmission = await Admission.findOne({ parent: req.user._id }).select("admissionStage");
    if (currentAdmission && currentAdmission.admissionStage > 1) {
      return res.status(409).json({ error: "Your discovery call is already done. Please message your counselor to set up another call." });
    }

    // Same time as the call they already have: nothing to change
    const sameCall = await Booking.findOne({ parent: req.user._id, type: "discovery_call", status: "scheduled", date: meetingDateUTC });
    if (sameCall) {
      return res.status(200).json({ message: "Booking confirmed", meetLink: sameCall.meetLink });
    }

    const activeCounselors = await Counselor.find({ isActive: true })
      .sort({ priority: 1 })
      .populate({ path: "user", model: User, select: "name email username _id" });

    const notes = `**New Discovery Call Booked!**\n\n**Parent:** ${parentName}\n**Email:** ${email}\n**Phone:** ${phone}\n**Child's Age:** ${childAge}\n**Schooling:** ${currentSchooling}\n\n**Additional Notes:** ${description || 'None'}`;
    const booked = await bookCounselorSlot({
      parentId: req.user._id,
      candidates: activeCounselors.map((c) => ({ counselorDoc: c, user: c.user })),
      date: meetingDateUTC,
      lengthMinutes: DISCOVERY_CALL_MINUTES,
      type: "discovery_call",
      title: title || `Discovery Call: ${parentName}`,
      summary: (counselorUser) => `[DISCOVERY CALL] ${parentName} & ${counselorUser.name}`,
      description: notes,
      parentEmail: email,
      guests: [req.user.username],
      eventColor: "bg-brand-orange",
      reminderMinutes: 10,
    });

    if (!booked) {
      return res.status(400).json({ error: "Sorry, this slot was just booked by someone else. Please select another time." });
    }
    const { booking: newBooking, user: assignedCounselorUser } = booked;

    // Sync Unified Admission Record
    await Admission.findOneAndUpdate(
      { parent: req.user._id },
      {
        $set: {
          admissionStage: 1,
          assignedCounselor: assignedCounselorUser._id,
          "stage1_Discovery.booking": newBooking._id,
          "leadDetails.childAge": childAge,
          "leadDetails.currentSchooling": currentSchooling
        }
      },
      { upsert: true, returnDocument: "after" }
    );

    // In-App Notification
    if (req.app && req.app.get("io")) {
       await sendAutoNotification(
         req.app,
         assignedCounselorUser._id, 
         `📞 New Discovery Call! You have been matched with ${parentName}.`, 
         "schedule",
         "System"
       );
    }

    // Our own email with the meeting link, next to Google's invite. Not waited for: a slow
    // mail server must not hold up the booking.
    transporter.sendMail({
      from: process.env.EMAIL,
      to: req.user.email,
      subject: discoveryCallSubject(meetingDateUTC, req.user.timeZone),
      html: discoveryCallTemplate({
        name: parentName || req.user.name,
        date: meetingDateUTC,
        timeZone: req.user.timeZone,
        minutes: DISCOVERY_CALL_MINUTES,
        counselorName: assignedCounselorUser.name,
        meetLink: hasRealMeetLink(newBooking.meetLink) ? newBooking.meetLink : "",
      }),
    }, (err) => { if (err) console.error("Discovery call email failed:", err.message); });

    // The same details on WhatsApp, if the parent ticked the box. Without a Meet link yet, the
    // calendar sync job sends it when the link arrives.
    if (whatsappOk === true && isBookingWhatsAppOn()) {
      const to = bookingWhatsAppNumber(phone, req.user.timeZone);
      if (to) {
        Booking.updateOne(
          { _id: newBooking._id },
          { $set: { whatsapp: { to, name: parentName || req.user.name, timeZone: req.user.timeZone } } }
        ).then(() => sendBookingWhatsApp(req.app, newBooking._id))
          .catch((err) => console.error("Booking WhatsApp failed:", err.message));
      }
    }

    // Signed up with Google: that gives no phone number, so keep the one from this form
    if (phone && !req.user.phone) await User.updateOne({ _id: req.user._id }, { $set: { phone } });

    // CRM: move the lead to "Trial Scheduled" and stop automated brochure follow-ups
    try {
      await linkCallFormToCrm({ name: parentName, phone, email, childAge, schooling: currentSchooling, date: meetingDateUTC });
      await markDiscoveryCallBooked({ phone: phone || req.user.phone, email: email || req.user.email, date: meetingDateUTC });
    } catch (crmErr) {
      console.error("CRM booking sync failed:", crmErr.message);
    }

    res.status(200).json({ message: "Booking confirmed", meetLink: newBooking.meetLink });

  } catch (error) {
    console.error("Failed to assign counselor and create meet:", error);
    res.status(500).json({ error: "Internal server error during booking." });
  }
});

// ==========================================
// 5. GET COUNSELOR DISCOVERY CALLS (DESK VIEW)
// ==========================================
router.get("/api/counselor/discovery-calls", authenticate, async (req, res) => {
  try {
    const { date } = req.query; 
    
    const counselor = await Counselor.findOne({ user: req.user._id });
    const tz = counselor ? counselor.timeZone : 'Asia/Kolkata';

    const targetMoment = date ? moment.tz(date, "YYYY-MM-DD", tz) : moment().tz(tz);
    const startOfDay = targetMoment.clone().startOf('day').toDate();
    const endOfDay = targetMoment.clone().endOf('day').toDate();

    const query = {
      date: { $gte: startOfDay, $lte: endOfDay },
      status: { $ne: "cancelled" } // 🚨 FIX: This strictly hides cancelled meetings!
    };
    
    if (!req.user.isAdmin) {
      query.counselor = req.user._id; 
    }
    // Demo families stay out of the staff desk
    const testIds = await hiddenTestAccountIds(req.user);
    if (testIds.length) query.parent = { $nin: testIds };

    const bookings = await Booking.find(query)
      .populate({ 
        path: "parent", 
        model: User, 
        select: "name email phone" 
      })
      .populate({
        path: "counselor",
        model: User, 
        select: "name username"
      })
      .sort({ date: 1 });

    const parentIds = bookings.map(b => b.parent?._id).filter(Boolean);
    const admissions = await Admission.find({ parent: { $in: parentIds } }).select("parent admissionStage");
    const stageMap = new Map(admissions.map(a => [a.parent.toString(), a.admissionStage]));

    const enrichedBookings = bookings.map(b => {
      const obj = b.toObject();
      if (obj.parent) {
        obj.parent.admissionStage = stageMap.get(obj.parent._id.toString()) || 1;
      }
      return obj;
    });
    
    res.status(200).json(enrichedBookings);
  } catch (error) {
    console.error("Error fetching counselor discovery calls:", error);
    res.status(500).json({ error: "Failed to load calls." });
  }
});

// ==========================================
// 6. UPDATE DISCOVERY CALL STATUS (COUNSELOR DESK)
// ==========================================
router.put("/api/counselor/update-discovery-status/:bookingId", authenticate, async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { action, counselorNotes, callType } = req.body; 

    const booking = await Booking.findById(bookingId).populate({
      path: "parent",
      model: User
    });
    if (!booking) return res.status(404).json({ error: "Booking record not found." });
    if (booking.type && booking.type !== "discovery_call") {
      return res.status(400).json({ error: "This is not a discovery call." });
    }
    if (!booking.parent) return res.status(404).json({ error: "This family's parent account no longer exists." });

    // The counselor on the call, the one the family is assigned to now, or an admin
    const currentAdmission = await Admission.findOne({ parent: booking.parent._id }).select("admissionStage assignedCounselor");
    const allowed = [booking.counselor, currentAdmission?.assignedCounselor].map(String);
    if (!allowed.includes(String(req.user._id)) && !req.user.isAdmin) {
      return res.status(403).json({ error: "Unauthorized access." });
    }

    if (["approve_step2", "mark_missed"].includes(action)) {
      // The attendance job may have moved them already; never pull a family back
      if (currentAdmission?.admissionStage > 1) {
        return res.status(409).json({ error: `This family is already on Stage ${currentAdmission.admissionStage}.` });
      }
      if (booking.status === "cancelled") return res.status(409).json({ error: "This call was cancelled." });
      if (booking.date > new Date()) return res.status(400).json({ error: "This call hasn't started yet." });
    }

    if (counselorNotes !== undefined) booking.counselorNotes = counselorNotes;
    if (callType) booking.callType = callType;

    const parent = booking.parent;
    let targetStage = 1;

    if (action === "approve_step2") {
      booking.status = "completed";
      booking.completedBy = "counselor_manual";
      booking.attendanceChecked = true;
      targetStage = 2;

      // Sync Admission Document
      await Admission.findOneAndUpdate(
        { parent: parent._id },
        {
          $set: {
            admissionStage: 2,
            // An admin pressing the button must not take the family from its counselor
            assignedCounselor: currentAdmission?.assignedCounselor || booking.counselor,
            "stage1_Discovery.completedAt": new Date()
          }
        },
        { upsert: true, returnDocument: "after" }
      );

      if (req.app && req.app.get("io")) {
        await sendAutoNotification(
          req.app, parent._id,
          `🎉 Great news! Your Discovery Call is complete. Stage 2: Assessment is unlocked.`,
          "homeschool-application", req.user.username
        );
      }
    } else if (action === "mark_missed") {
      booking.status = "missed";
      booking.attendanceChecked = true;
      
      if (req.app && req.app.get("io")) {
        await sendAutoNotification(
          req.app, parent._id,
          `📅 Your Discovery Call was marked as missed. Please reschedule from your portal.`,
          "homeschool-application", req.user.username
        );
      }
    }

    // Schema Validation Safety Backfills
    if (!booking.email && parent?.email) booking.email = parent.email;
    if (!booking.phone && parent?.phone) booking.phone = parent.phone;
    if (!booking.time) {
      booking.time = moment(booking.date).tz(tzUtil.DEFAULT_TIME_ZONE).format("HH:mm");
    }

    await booking.save();

    res.status(200).json({ 
      success: true, 
      message: "Status updated successfully!", 
      booking,
      currentParentStage: targetStage 
    });

  } catch (error) {
    console.error("Error updating discovery status:", error);
    res.status(500).json({ error: "Failed to update status." });
  }
});
// ==========================================
// 8. FETCH ADMISSION PROGRESS (PARENT PORTAL)
// ==========================================
router.get("/api/my-admission-progress", authenticate, async (req, res) => {
  try {
    const admission = await Admission.findOne({ parent: req.user._id })
      .populate({
        path: "stage1_Discovery.booking",
        model: Booking,
        select: "meetLink date time status"
      })
      .populate({
        path: "stage3_Recommendation.booking",
        model: Booking,
        select: "meetLink date time status"
      });

    if (!admission) {
      return res.status(200).json({
        admissionStage: 1,
        meetLink: null,
        meetingDateISO: null
      });
    }

    // A missed call is over: without its details the parent gets the booking form again
    const discoveryCall = admission.stage1_Discovery?.booking;
    const call = admission.admissionStage === 1 && discoveryCall?.status === "missed" ? null : discoveryCall;

    res.status(200).json({
      admissionStage: admission.admissionStage,
      meetLink: call?.meetLink || null,
      meetingDateISO: call?.date || null,
      leadDetails: admission.leadDetails || null, // Added so frontend can fallback to student name
      stage2_Assessment: admission.stage2_Assessment || null,
      stage3_Recommendation: admission.stage3_Recommendation || null,
      stage4_ClassesBegin: admission.stage4_ClassesBegin || null,
      stage5_Confirmation: admission.stage5_Confirmation || null,
      stage6_Observation: admission.stage6_Observation || null
    });

  } catch (error) {
    console.error("Error fetching admission progress:", error);
    res.status(500).json({ error: "Failed to load progress." });
  }
});
// ==========================================
// 9. FETCH PARENT'S ACTIVE DISCOVERY CALL
// ==========================================
router.get("/api/my-discovery-call", authenticate, async (req, res) => {
  try {
    const booking = await Booking.findOne({ 
      parent: req.user._id, 
      status: "scheduled" 
    }).sort({ createdAt: -1 });

    if (booking) {
      return res.status(200).json({ 
        hasBooking: true,
        meetLink: booking.meetLink, 
        meetingDateISO: booking.date 
      });
    }

    res.status(200).json({ hasBooking: false });
  } catch (error) {
    console.error("Error fetching discovery call:", error);
    res.status(500).json({ error: "Server error" });
  }
});

// ==========================================
// 10. (removed) GET /api/booked-slots listed every upcoming meeting time to anyone and
// nothing used it (AD18). Free times come from /api/available-slots.

// ==========================================
// 11. ADMIN: TOGGLE COUNSELOR PRIVILEGES
// ==========================================
router.put("/api/admin/toggle-counselor/:username", authenticate, async (req, res) => {
  try {
    if (!req.user.isAdmin) {
      return res.status(403).json({ error: "Access denied. Admins only." });
    }

    const user = await User.findOne({ username: req.params.username });
    if (!user) return res.status(404).json({ error: "User not found" });

    let counselor = await Counselor.findOne({ user: user._id });
    let currentStatus = false;

    if (counselor) {
      counselor.isActive = !counselor.isActive;
      await counselor.save();
      currentStatus = counselor.isActive;
    } else {
      await Counselor.create({ 
        user: user._id, 
        isActive: true,
        priority: 1,
        timeZone: "Asia/Kolkata",
        baseAvailability: [],
        dateOverrides: []
      });
      currentStatus = true;
    }

    if (currentStatus === true) {
      await sendAutoNotification(
        req.app, 
        user._id, 
        `🎉 You are now an Admissions Counselor! Please set your weekly hours.`, 
        "counselor-schedule", 
        req.user.username
      );
    } else {
      await sendAutoNotification(
        req.app, 
        user._id, 
        `🛑 Your Admissions Counselor access has been temporarily revoked.`, 
        "settings", 
        req.user.username
      );
    }

    res.status(200).json({ 
      success: true, 
      message: `Counselor access ${currentStatus ? 'granted' : 'revoked'} for @${user.username}`,
      isCounselor: currentStatus 
    });

  } catch (error) {
    console.error("Toggle Counselor Error:", error);
    res.status(500).json({ error: "Failed to toggle counselor status" });
  }
});

// ==========================================
// STAGE 2: FETCH ASSESSMENT PROGRESS
// ==========================================
router.get("/api/assessment-progress", authenticate, async (req, res) => {
  try {
    let assessment = await Assessment.findOne({ parent: req.user._id })
      .populate("liveTest.booking");

    if (!assessment) {
      // Create a blank slate if they just entered Stage 2
      const admission = await Admission.findOne({ parent: req.user._id });
      if (!admission) return res.status(404).json({ error: "No admission record found." });

      assessment = new Assessment({ 
        parent: req.user._id,
        admission: admission._id,
        currentStep: 1
      });
      await assessment.save();

      // Link it to the Admission pipeline
      admission.stage2_Assessment.assessmentRecord = assessment._id;
      await admission.save();
    }

    res.status(200).json(assessment);
  } catch (error) {
    console.error("Fetch Assessment Error:", error);
    res.status(500).json({ error: "Failed to fetch assessment progress." });
  }
});

// ==========================================
// STAGE 2: AUTO-SAVE QUESTIONNAIRE & DOCS
// ==========================================
router.put("/api/assessment/auto-save", authenticate, async (req, res) => {
  try {
    const { currentStep, questionnaire } = req.body;
    // AD12: documents are added/removed only by the upload and delete routes, and the
    // parent can only move between the form steps (1-2). Step 3 opens via submit-form.
    const assessment = await Assessment.findOne({ parent: req.user._id });
    if (!assessment) return res.status(404).json({ error: "No assessment found. Please reload the page." });

    if (!assessment.liveTest?.deadline) {
      const step = parseInt(currentStep, 10);
      if (step === 1 || step === 2) assessment.currentStep = step;
      if (questionnaire && typeof questionnaire === "object") {
        const q = assessment.questionnaire || {};
        for (const key of ["learningStyle", "struggles", "timeCommitment", "techReady", "internetConnection"]) {
          if (typeof questionnaire[key] === "string") q[key] = questionnaire[key].slice(0, 5000);
        }
        if (Array.isArray(questionnaire.strengths)) {
          q.strengths = questionnaire.strengths.filter((x) => typeof x === "string").slice(0, 50);
        }
        assessment.questionnaire = q;
      }
      await assessment.save();
    }

    res.status(200).json({ message: "Progress saved", assessment });
  } catch (error) {
    console.error("Auto-save Error:", error);
    res.status(500).json({ error: "Failed to auto-save." });
  }
});

// ==========================================
// STAGE 2: SUBMIT FORM & START 7-DAY TIMER
// ==========================================
router.post("/api/assessment/submit-form", authenticate, async (req, res) => {
  try {
    const existing = await Assessment.findOne({ parent: req.user._id });
    if (!existing) return res.status(404).json({ error: "No assessment found. Please reload the page." });

    // AD12: submitting again keeps the first deadline (the 7 days don't restart)
    if (existing.liveTest?.deadline) {
      return res.status(200).json({ message: "Form already submitted.", assessment: existing });
    }

    // 1. Set the deadline to exactly 7 days from right now
    const deadlineDate = new Date();
    deadlineDate.setDate(deadlineDate.getDate() + 7);

    const assessment = await Assessment.findOneAndUpdate(
      { _id: existing._id, "liveTest.deadline": null },
      { 
        $set: { 
          currentStep: 3, 
          "liveTest.deadline": deadlineDate 
        } 
      },
      { returnDocument: "after" }
    );
    if (!assessment) {
      return res.status(200).json({ message: "Form already submitted.", assessment: await Assessment.findById(existing._id) });
    }

    // 2. Update pipeline status
    const admission = await Admission.findOneAndUpdate(
      { parent: req.user._id },
      { $set: { "stage2_Assessment.status": "questionnaire_done" } },
      { returnDocument: "after" }
    );

    // 3. Notify the assigned Counselor (Optional)
    if (admission?.assignedCounselor && req.app && req.app.get("io")) {
       await sendAutoNotification(
         req.app, admission.assignedCounselor, 
         `📝 Assessment Form submitted by ${req.user.name}. They have 7 days to book the live test.`, 
         "admissions-desk", req.user.username
       );
    }

    res.status(200).json({ message: "Form submitted. Timer started!", assessment });
  } catch (error) {
    console.error("Submit Form Error:", error);
    res.status(500).json({ error: "Failed to submit form." });
  }
});

// ==========================================
// STAGE 2: BOOK LIVE TEST (GOOGLE MEET)
// ==========================================
// Booking again before the test replaces the earlier booking (reschedule, AD11).
router.post("/api/assessment/book-live-test", authenticate, async (req, res) => {
  try {
    const meetingDateUTC = slots.parseSlotDate(req.body.date);
    if (!meetingDateUTC) {
      return res.status(400).json({ error: "Please pick a valid time in the future." });
    }

    // 1. Get their existing Admission & Counselor
    const admission = await Admission.findOne({ parent: req.user._id });
    if (!admission || !admission.assignedCounselor) {
      return res.status(400).json({ error: "No counselor assigned. Please contact support." });
    }
    if (admission.admissionStage !== 2) {
      return res.status(400).json({ error: "The live test can only be booked during Stage 2." });
    }
    
    const assessment = await Assessment.findOne({ parent: req.user._id });
    if (!assessment || !assessment.liveTest?.deadline) {
      return res.status(400).json({ error: "Please submit the assessment form first." });
    }
    if (assessment.liveTest.status === "completed") {
      return res.status(400).json({ error: "The live test is already done." });
    }
    // Check if they missed the 7-day deadline to click "book"
    if (new Date() > new Date(assessment.liveTest.deadline)) {
      return res.status(400).json({ error: "Your 7-day window has expired. Your application has been discarded. Please contact support." });
    }
    if (meetingDateUTC > new Date(assessment.liveTest.deadline)) {
      return res.status(400).json({ error: "The test date must be scheduled within your 7-day window." });
    }

    const sameTest = await Booking.findOne({ parent: req.user._id, type: "assessment_test", status: "scheduled", date: meetingDateUTC });
    if (sameTest) {
      return res.status(200).json({ message: "Test Scheduled successfully!", meetLink: sameTest.meetLink });
    }

    const counselorUser = await User.findById(admission.assignedCounselor).select("name email username _id");
    const counselorDoc = await Counselor.findOne({ user: admission.assignedCounselor });

    const notes = `**Stage 2 Live Baseline Test**\n\nParent: ${req.user.name}\nEmail: ${req.user.email}\nPhone: ${req.user.phone}`;
    const booked = await bookCounselorSlot({
      parentId: req.user._id,
      candidates: [{ counselorDoc, user: counselorUser }],
      date: meetingDateUTC,
      lengthMinutes: 45,
      type: "assessment_test",
      title: `Live Test: ${req.user.name}`,
      summary: (u) => `[LIVE TEST] ${req.user.name} & ${u.name}`,
      description: notes,
      parentEmail: req.user.email,
      guests: [req.user.username],
      eventColor: "bg-blue-500",
    });
    if (!booked) {
      return res.status(400).json({ error: "This slot was just taken. Please select another." });
    }

    // Update Assessment & Admission pipelines
    assessment.liveTest.booking = booked.booking._id;
    assessment.liveTest.status = "scheduled";
    await assessment.save();

    admission.stage2_Assessment.status = "test_scheduled";
    await admission.save();

    res.status(200).json({ message: "Test Scheduled successfully!", meetLink: booked.booking.meetLink });

  } catch (error) {
    console.error("Test Booking Error:", error);
    res.status(500).json({ error: "Failed to book test." });
  }
});

// ==========================================
// STAGE 2: UPLOAD DOCUMENT TO PARENT DRIVE FOLDER
// ==========================================
router.post("/api/assessment/upload-document", authenticate, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded." });

    // The server records each upload on the assessment (AD12: the client can't edit the list)
    const ownAssessment = await Assessment.findOne({ parent: req.user._id }).select("documents");
    if (!ownAssessment) return res.status(404).json({ error: "No assessment found. Please reload the page." });
    if ((ownAssessment.documents || []).length >= 10) {
      return res.status(400).json({ error: "Max 10 documents allowed." });
    }

    // 1. Authenticate with Google Drive (Impersonating Admin)
    const auth = new google.auth.JWT({
      email: process.env.GOOGLE_CLIENT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/drive'],
      subject: 'admin@curiousteamlearning.com'
    });

    const drive = google.drive({ version: 'v3', auth });
    const mainFolderId = process.env.GOOGLE_DRIVE_ADMISSIONS_FOLDER_ID;
    const parentEmail = req.user.email.toLowerCase().trim();

    // 2. SEARCH: Check if a folder named after the parent's email already exists
    const searchRes = await drive.files.list({
      q: `'${mainFolderId}' in parents and name = '${parentEmail}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id, name)'
    });

    let targetFolderId;

    if (searchRes.data.files.length > 0) {
      // Parent folder exists!
      targetFolderId = searchRes.data.files[0].id;
    } else {
      // 3. CREATE: Folder doesn't exist yet, make a new one named after parent's email
      const folderRes = await drive.files.create({
        requestBody: {
          name: parentEmail,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [mainFolderId]
        },
        fields: 'id'
      });
      targetFolderId = folderRes.data.id;
    }

    // 4. STREAM FILE: Upload into the parent's specific folder
    const bufferStream = new Readable();
    bufferStream.push(req.file.buffer);
    bufferStream.push(null);

    const fileName = `${req.file.originalname}`;

    const driveResponse = await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [targetFolderId] // 🚨 Uploads inside parent's email folder!
      },
      media: {
        mimeType: req.file.mimetype,
        body: bufferStream
      },
      fields: "id, webViewLink"
    });

    // 5. Make file viewable for the parent, counselors and admins (not public)
    await shareAdmissionFile(drive, driveResponse.data.id, parentEmail);

    await Assessment.updateOne(
      { _id: ownAssessment._id },
      { $push: { documents: { title: String(req.file.originalname || "Document").slice(0, 200), fileUrl: driveResponse.data.webViewLink, driveFileId: driveResponse.data.id } } }
    );

    res.status(200).json({ 
      message: "File uploaded successfully", 
      fileId: driveResponse.data.id,
      fileUrl: driveResponse.data.webViewLink 
    });

  } catch (error) {
    console.error("Google Drive Upload Error:", error);
    res.status(500).json({ error: "Failed to upload document to Drive." });
  }
});

// ==========================================
// STAGE 2: DELETE DOCUMENT FROM GOOGLE DRIVE
// ==========================================
router.delete("/api/assessment/document/:fileId", authenticate, async (req, res) => {
  try {
    const fileId = req.params.fileId;
    
    // 1. Authenticate with Google (Impersonating Admin)
    const auth = new google.auth.JWT({
      email: process.env.GOOGLE_CLIENT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/drive'],
      subject: 'admin@curiousteamlearning.com'
    });
    
    const drive = google.drive({ version: 'v3', auth });

    // 2. Only a file that belongs to this parent may be deleted: either it is in their
    //    saved documents, or it sits in their own folder (named after their email).
    const ownsInAssessment = await Assessment.exists({ parent: req.user._id, "documents.driveFileId": fileId });
    if (!ownsInAssessment) {
      let inOwnFolder = false;
      try {
        const parentEmail = req.user.email.toLowerCase().trim();
        const meta = await drive.files.get({ fileId, fields: "parents" });
        for (const folderId of meta.data.parents || []) {
          const folder = await drive.files.get({ fileId: folderId, fields: "name, parents" });
          if (folder.data.name === parentEmail && (folder.data.parents || []).includes(process.env.GOOGLE_DRIVE_ADMISSIONS_FOLDER_ID)) {
            inOwnFolder = true;
            break;
          }
        }
      } catch (lookupErr) {
        console.log("Drive ownership lookup failed:", lookupErr.message);
      }
      if (!inOwnFolder) {
        return res.status(403).json({ error: "You can only delete your own documents." });
      }
    }

    // 3. Delete the file from Google Drive
    try {
      await drive.files.delete({ fileId: fileId });
    } catch (driveErr) {
      console.log("Drive file not found or already deleted:", driveErr.message);
      // We continue even if Drive fails, so we can clean up the MongoDB array!
    }

    // 3. Remove from MongoDB Assessment Document
    const updatedAssessment = await Assessment.findOneAndUpdate(
      { parent: req.user._id },
      { $pull: { documents: { driveFileId: fileId } } },
      { returnDocument: "after" }
    );

    res.status(200).json({ 
      message: "Document deleted successfully", 
      documents: updatedAssessment ? updatedAssessment.documents : []
    });

  } catch (error) {
    console.error("Delete Document Error:", error);
    res.status(500).json({ error: "Failed to delete document." });
  }
});

// ==========================================
// STAGE 2: UPLOAD TEST ANSWER SHEET
// ==========================================
router.post("/api/assessment/upload-test-answers", authenticate, upload.array("files", 10), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: "Please select at least one file." });
    }

    const auth = new google.auth.JWT({
      email: process.env.GOOGLE_CLIENT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/drive'],
      subject: 'admin@curiousteamlearning.com'
    });

    const drive = google.drive({ version: 'v3', auth });
    const mainFolderId = process.env.GOOGLE_DRIVE_ADMISSIONS_FOLDER_ID;
    const parentEmail = req.user.email.toLowerCase().trim();

    // 1. Get or Create Parent's Drive Subfolder
    const searchRes = await drive.files.list({
      q: `'${mainFolderId}' in parents and name = '${parentEmail}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id)'
    });

    let targetFolderId;
    if (searchRes.data.files.length > 0) {
      targetFolderId = searchRes.data.files[0].id;
    } else {
      const folderRes = await drive.files.create({
        requestBody: { name: parentEmail, mimeType: 'application/vnd.google-apps.folder', parents: [mainFolderId] },
        fields: 'id'
      });
      targetFolderId = folderRes.data.id;
    }

    // 2. Upload Answer Sheets
    const uploadedFiles = [];
    for (const file of req.files) {
      const bufferStream = new Readable();
      bufferStream.push(file.buffer);
      bufferStream.push(null);

      const driveRes = await drive.files.create({
        requestBody: {
          name: `[TEST-SHEET] - ${file.originalname}`,
          parents: [targetFolderId]
        },
        media: { mimeType: file.mimetype, body: bufferStream },
        fields: "id, webViewLink"
      });

      await shareAdmissionFile(drive, driveRes.data.id, parentEmail);

      uploadedFiles.push({
        title: file.originalname,
        fileUrl: driveRes.data.webViewLink,
        driveFileId: driveRes.data.id
      });
    }

    // 3. Save to Assessment Schema & Complete Stage 2
    const assessment = await Assessment.findOneAndUpdate(
      { parent: req.user._id },
      { 
        $push: { documents: { $each: uploadedFiles } },$set: { "liveTest.status": "completed" }
      },
      { returnDocument: "after" }
    );

    // Update Stage in Admission Pipeline
    await Admission.findOneAndUpdate(
      { parent: req.user._id },
      { $set: { "stage2_Assessment.status": "completed" } }
    );

    res.status(200).json({ message: "Answer sheets uploaded successfully!", assessment });

  } catch (error) {
    console.error("Test Sheet Upload Error:", error);
    res.status(500).json({ error: "Failed to upload test sheets." });
  }
});


/// ==========================================
// COUNSELOR: FETCH FULL STUDENT DOSSIER
// ==========================================
router.get("/api/counselor/dossier/:identifier", authenticate, async (req, res) => {
  try {
    const identifier = req.params.identifier;
    if (!mongoose.isValidObjectId(identifier)) {
      return res.status(404).json({ error: "Admission record not found." });
    }

    // 1. First, try to find the record assuming the ID is an Admission ID (Pipeline View)
    let admission = await Admission.findById(identifier)
      .populate({ path: "parent", select: "name email phone username photo timeZone", model: User })
      .populate({ path: "assignedCounselor", select: "name username", model: User })
      .populate({ path: "stage2_Assessment.assessmentRecord", model: Assessment });

    // 2. If it fails, try finding it assuming the ID is a Parent ID (Schedule View)
    if (!admission) {
      admission = await Admission.findOne({ parent: identifier })
        .populate({ path: "parent", select: "name email phone username photo timeZone", model: User })
        .populate({ path: "assignedCounselor", select: "name username", model: User })
        .populate({ path: "stage2_Assessment.assessmentRecord", model: Assessment });
    }

    // 3. If STILL not found, then it truly doesn't exist
    if (!admission) {
      return res.status(404).json({ error: "Admission record not found." });
    }

    if (!admission.parent) {
      return res.status(404).json({ error: "This admission's parent account no longer exists." });
    }

    const relatedBookings = await Booking.find({ parent: admission.parent._id })
      .sort({ date: -1, time: -1 }) 
      .populate({ path: "counselor", select: "name username", model: User });

    res.status(200).json({ 
      admission, 
      relatedBookings 
    });

  } catch (error) {
    console.error("Dossier Fetch Error:", error);
    res.status(500).json({ error: "Failed to load student dossier." });
  }
});

// ==========================================
// COUNSELOR: FETCH ADMISSIONS BY STAGE
// ==========================================
router.get("/api/counselor/admissions", authenticate, async (req, res) => {
  try {
    const stage = parseInt(req.query.stage) || 1;
    
    // 🚨 SECURITY FIX: Ensure normal counselors only see their own assigned leads!
    const query = { admissionStage: stage };
    if (!req.user.isAdmin) {
      query.assignedCounselor = req.user._id;
    }
    // Demo families stay out of the staff desk
    const testIds = await hiddenTestAccountIds(req.user);
    if (testIds.length) query.parent = { $nin: testIds };
    
    const admissions = await Admission.find(query)
      .populate({ path: "parent", select: "name email phone username photo timeZone", model: User })
      .populate({ path: "assignedCounselor", select: "name username", model: User })
      .populate({ path: "stage2_Assessment.assessmentRecord", model: Assessment })
      .sort({ updatedAt: -1 });

    res.status(200).json(admissions);
  } catch (error) {
    console.error("Fetch Stage Admissions Error:", error);
    res.status(500).json({ error: "Failed to fetch admissions for pipeline view." });
  }
});

// AD16: the old PUT /api/counselor/advance-stage/:admissionId copied any request fields
// into the admission (skipping the 48% scholarship cap and the payment step). Nothing
// used it, so it was removed; each stage has its own checked route.

// ==========================================
// COUNSELOR: AUTO-SAVE DOSSIER DRAFT (STAGE 3)
// ==========================================
router.put("/api/counselor/autosave-dossier/:admissionId", authenticate, async (req, res) => {
  try {
    const { 
      teacherBaselineNotes, 
      recommendedPathway, 
      classEquivalent, 
      classDuration, 
      workingPlan, 
      scholarshipPercent 
    } = req.body;

    const plan = await HomeschoolPlan.findOne({ isActive: true });
    const safeScholarship = clampScholarship(scholarshipPercent, plan?.maxScholarshipAllowed ?? DEFAULT_MAX_SCHOLARSHIP);

    // 1. Silent save to Assessment (Internal Notes)
    await Assessment.findOneAndUpdate(
      { admission: req.params.admissionId },
      { $set: { "liveTest.teacherBaselineNotes": teacherBaselineNotes } }
    );

    // 2. Silent save to Admission Pipeline Data
    const updatedAdmission = await Admission.findByIdAndUpdate(
      req.params.admissionId,
      {
        $set: {
          "stage3_Recommendation.recommendedPathway": recommendedPathway,
          "stage3_Recommendation.classEquivalent": classEquivalent,
          "stage3_Recommendation.classDuration": classDuration,
          "stage3_Recommendation.workingPlan": workingPlan,
          "stage3_Recommendation.scholarshipPercent": safeScholarship,
        }
      },
      { returnDocument: "after" }
    );
    if (!updatedAdmission) return res.status(404).json({ error: "Admission not found." });

    res.status(200).json({ message: "Dossier autosaved securely.", admission: updatedAdmission });
  } catch (error) {
    console.error("Autosave Dossier Error:", error);
    res.status(500).json({ error: "Failed to autosave dossier." });
  }
});

// ==========================================
// COUNSELOR: SAVE NOTES & ADVANCE TO STAGE 3
// ==========================================
router.post("/api/counselor/complete-stage2", authenticate, async (req, res) => {
  try {
    const { 
      admissionId, 
      teacherBaselineNotes, 
      recommendedPathway,
      classEquivalent,
      classDuration,
      workingPlan,
      scholarshipPercent
    } = req.body;
    if (!mongoose.isValidObjectId(admissionId) || !(await Admission.exists({ _id: admissionId }))) {
      return res.status(404).json({ error: "Admission not found." });
    }

    const plan = await HomeschoolPlan.findOne({ isActive: true });
    const safeScholarship = clampScholarship(scholarshipPercent, plan?.maxScholarshipAllowed ?? DEFAULT_MAX_SCHOLARSHIP);

    // 1. Save Evaluation Notes to Assessment Document
    const assessment = await Assessment.findOneAndUpdate(
      { admission: admissionId },
      { 
        $set: { 
          "liveTest.teacherBaselineNotes": teacherBaselineNotes,
          "liveTest.status": "completed"
        } 
      },
      { returnDocument: "after" }
    );

    // The parent gets 7 days to book the plan review call, counted from the teacher's approval
    const callDeadline = new Date();
    callDeadline.setDate(callDeadline.getDate() + 7);

    // 2. Advance Admission Stage to 3 and save the entire custom plan!
    const admission = await Admission.findByIdAndUpdate(
      admissionId,
      {
        $set: {
          admissionStage: 3,
          "stage2_Assessment.status": "completed",
          "stage3_Recommendation.status": "pending",
          "stage3_Recommendation.callDeadline": callDeadline,
          // The new comprehensive Stage 3 Plan payload:
          "stage3_Recommendation.recommendedPathway": recommendedPathway,
          "stage3_Recommendation.classEquivalent": classEquivalent,
          "stage3_Recommendation.classDuration": classDuration,
          "stage3_Recommendation.workingPlan": workingPlan,
          "stage3_Recommendation.scholarshipPercent": safeScholarship,
          "stage3_Recommendation.feePaid": false
        }
      },
      { returnDocument: "after" }
    );

    res.status(200).json({ message: "Stage 2 completed! Student moved to Stage 3.", admission });
  } catch (error) {
    console.error("Complete Stage 2 Error:", error);
    res.status(500).json({ error: "Failed to complete Stage 2." });
  }
});

// ==========================================
// STAGE 2 -> 3: COMPLETE TEST & UNLOCK STAGE 3 SCHEDULER
// ==========================================
router.post("/api/assessment/complete-test", authenticate, async (req, res) => {
  try {
    // 1. Lock the assessment test status to completed
    await Assessment.findOneAndUpdate(
      { parent: req.user._id },
      { $set: { "liveTest.status": "completed" } }
    );
    
    // 2. Stage 3 stays locked: the teacher reviews the answers and the counselor
    //    unlocks it through /api/counselor/complete-stage2 (plan, price, scholarship).
    const admission = await Admission.findOne({ parent: req.user._id }).select("assignedCounselor");

    // 3. Tell the counselor (or the admins, if none is assigned) that a review is waiting
    try {
      const reviewers = admission?.assignedCounselor
        ? [admission.assignedCounselor]
        : (await User.find({ isAdmin: true }).select("_id").lean()).map((u) => u._id);
      await Promise.all(reviewers.map((id) =>
        sendAutoNotification(
          req.app,
          id,
          `📝 ${req.user.name || req.user.username} submitted their child's test answers. Please review and finish Stage 2.`,
          "admissions-desk",
          req.user.username
        )
      ));
    } catch (notifyErr) {
      console.error("Complete Test notify error:", notifyErr);
    }
    
    res.status(200).json({ message: "Answers submitted! The teacher will review them before Stage 3 opens." });
  } catch (error) {
    console.error("Complete Test Error:", error);
    res.status(500).json({ error: "Failed to complete test." });
  }
});
// ==========================================
// STAGE 3: PARENT SCHEDULES RECOMMENDATION CALL
// ==========================================
// Booking again before the call replaces the earlier booking (reschedule, AD11).
router.post("/api/parent/book-recommendation-call", authenticate, async (req, res) => {
  try {
    const { date } = req.body;
    if (!date) return res.status(400).json({ error: "Missing meeting date." });
    const meetingDateUTC = slots.parseSlotDate(date);
    if (!meetingDateUTC) return res.status(400).json({ error: "Please pick a valid time in the future." });

    const admission = await Admission.findOne({ parent: req.user._id });
    if (!admission || !admission.assignedCounselor) {
      return res.status(400).json({ error: "No counselor assigned." });
    }
    if (admission.admissionStage !== 3) {
      return res.status(400).json({ error: "The plan review call can only be booked during Stage 3." });
    }
    if (admission.stage3_Recommendation?.status === "call_completed") {
      return res.status(400).json({ error: "Your plan review call is already done." });
    }

    const sameCall = await Booking.findOne({ parent: req.user._id, type: "recommendation_call", status: "scheduled", date: meetingDateUTC });
    if (sameCall) {
      await Admission.updateOne(
        { _id: admission._id },
        { $set: { "stage3_Recommendation.booking": sameCall._id, "stage3_Recommendation.status": "call_scheduled" } }
      );
      return res.status(200).json({ message: "Call scheduled successfully!" });
    }

    const counselorUser = await User.findById(admission.assignedCounselor).select("name email username _id");
    const counselorDoc = await Counselor.findOne({ user: admission.assignedCounselor });
    const parentName = req.user.name || "Parent";

    const booked = await bookCounselorSlot({
      parentId: req.user._id,
      candidates: [{ counselorDoc, user: counselorUser }],
      date: meetingDateUTC,
      lengthMinutes: 45,
      type: "recommendation_call",
      title: `Plan Review: ${parentName}`,
      summary: (u) => `[PLAN REVIEW] ${parentName} & ${u.name || "Counselor"}`,
      description: `Plan review call with ${parentName} (${req.user.email || ""})`,
      parentEmail: req.user.email,
      guests: [req.user.username || "Parent"],
      eventColor: "bg-purple-500",
    });
    if (!booked) return res.status(400).json({ error: "This slot was just taken. Please select another." });

    await Admission.updateOne(
      { _id: admission._id },
      { 
        $set: { 
          "stage3_Recommendation.booking": booked.booking._id,
          "stage3_Recommendation.status": "call_scheduled"
        } 
      }
    );

    res.status(200).json({ message: "Call scheduled successfully!" });
  } catch (error) {
    console.error("Book Call Error (500):", error);
    res.status(500).json({ error: "Failed to book call." });
  }
});

// AD3: the old POST /api/parent/confirm-enrollment let a parent mark their own fee as
// paid with no payment. It was removed; Stage 4 now opens only from a verified payment
// (router/paymentRoutes.js).

// ==========================================
// COUNSELOR: MARK STAGE 3 CALL COMPLETE (UNLOCKS PAYMENT FOR PARENT)
// ==========================================
router.put("/api/counselor/complete-stage3-call/:admissionId", authenticate, async (req, res) => {
  try {
    const admission = await Admission.findByIdAndUpdate(
      req.params.admissionId,
      {
        $set: { "stage3_Recommendation.status": "call_completed" }
      },
      { returnDocument: "after" }
    );
    if (!admission) return res.status(404).json({ error: "Admission not found." });

    // Optional: Update the specific Booking document to 'completed' as well
    if (admission.stage3_Recommendation.booking) {
      await Booking.findByIdAndUpdate(admission.stage3_Recommendation.booking, { status: "completed" });
    }

    res.status(200).json({ message: "Call marked complete. Plan revealed to parent!", admission });
  } catch (error) {
    console.error("Complete Stage 3 Call Error:", error);
    res.status(500).json({ error: "Failed to mark call as complete." });
  }
});

// ==========================================
// STAGE 4: PARENT REQUESTS REFUND (5-DAY GUARANTEE)
// ==========================================
router.post("/api/parent/request-refund", authenticate, async (req, res) => {
  try {
    const admission = await Admission.findOne({ parent: req.user._id });
    if (!admission || admission.admissionStage !== 4) return res.status(400).json({ error: "Invalid stage." });

    // No window yet = classes haven't been scheduled, so nothing has been taught: a refund
    // can still be asked for. Once scheduled, the window closes when the 5th class ends.
    const windowEnd = admission.stage4_ClassesBegin.refundWindowEndsAt;
    if (windowEnd && new Date() > new Date(windowEnd)) {
        return res.status(400).json({ error: "Comfort Guarantee window has expired." });
    }

    admission.stage4_ClassesBegin.refundRequested = true;
    admission.stage4_ClassesBegin.status = "refund_requested";
    await admission.save();

    if (admission.assignedCounselor && req.app && req.app.get("io")) {
        await sendAutoNotification(req.app, admission.assignedCounselor, `⚠️ Refund Requested by ${req.user.name} under the 5-Day Guarantee.`, "admissions-desk", "System");
    }

    res.status(200).json({ message: "Refund request submitted. Our team will contact you within 24 hours." });
  } catch (error) {
    res.status(500).json({ error: "Failed to process refund request." });
  }
});

// ==========================================
// 1. GENERATE RECURRING 10-DAY INDUCTION SCHEDULE
// ==========================================
router.put("/api/counselor/generate-induction-schedule/:admissionId", authenticate, async (req, res) => {
  try {
    const { startDate, startTime, holidays, teacherUsername } = req.body;
    
    if (!startDate || !startTime || !teacherUsername) {
      return res.status(400).json({ error: "Start Date, Time, and Teacher required." });
    }

    const admission = await Admission.findById(req.params.admissionId).populate("parent");
    if (!admission || !admission.parent) return res.status(404).json({ error: "Admission not found." });
    const teacher = await User.findOne({ username: teacherUsername });
    if (!teacher) return res.status(404).json({ error: "Teacher not found." });
    // CO2: only an admin-approved teacher (or admin) may teach a family's classes
    if (!isVerifiedTeacher(teacher) && !teacher.isAdmin) {
      return res.status(400).json({ error: "This teacher isn't verified yet. Approve them in Admin first." });
    }
    const parent = admission.parent;

    // AD14: generating again replaces the old schedule, but only before classes begin
    // (after that, move single classes instead so the taught ones stay on record)
    const oldClasses = admission.stage4_ClassesBegin?.scheduledClasses || [];
    if (oldClasses.some((c) => c.status === "completed" || new Date(c.date) <= new Date())) {
      return res.status(409).json({ error: "Classes have already begun. Move single classes instead of making a new schedule." });
    }
    const oldEventIds = [...new Set(oldClasses.map((c) => c.eventId && String(c.eventId)).filter(Boolean))];

    // Start date, time and holidays are wall clock in the counselor's time zone (sent by
    // the browser). Every class is saved as UTC; Google gets the same zone so the
    // weekday rule and holidays line up with what the counselor saw.
    const counselorProfile = await Counselor.findOne({ user: req.user._id }).select("timeZone");
    const tz = tzUtil.pickTimeZone(req.timeZone, req.body.timeZone, counselorProfile?.timeZone);

    const durationStr = admission.stage3_Recommendation?.classDuration || "1 Hour";
    const durationHours = parseFloat(durationStr);
    const durationMinutes = Math.round((Number.isFinite(durationHours) && durationHours > 0 && durationHours <= 8 ? durationHours : 1) * 60);

    const firstDay = tzUtil.zonedDay(startDate, tz);
    if (!firstDay || !tzUtil.zonedDateTime(startDate, startTime, tz)) {
      return res.status(400).json({ error: "Please give a valid start date and time." });
    }
    const holidayList = Array.isArray(holidays) ? holidays.filter((h) => typeof h === "string") : [];

    // 1. Compute the 10 class days in the counselor's zone
    const validDates = [];
    const holidayExDates = [];
    let currentMoment = firstDay.clone();

    while (validDates.length < 10) {
      const day = currentMoment.day();
      const dateStr = currentMoment.format("YYYY-MM-DD");
      
      // Exact local hour/minute on that day (moment-timezone handles DST changes)
      const classMoment = tzUtil.zonedDateTime(dateStr, startTime, tz);
      
      if (day !== 0 && day !== 6 && !holidayList.includes(dateStr)) {
        validDates.push(classMoment.toDate());
      } else if (holidayList.includes(dateStr)) {
        // EXDATE expects local time format YYYYMMDDTHHmmss (NO 'Z')
        holidayExDates.push(classMoment.format("YYYYMMDDTHHmmss"));
      }
      currentMoment.add(1, 'days');
    }

    if (validDates[0] <= new Date()) {
      return res.status(400).json({ error: "The first class must be in the future." });
    }

    const classEnd = (d) => new Date(d.getTime() + durationMinutes * 60000);
    const startTimeString = moment(validDates[0]).tz(tz).format("HH:mm");
    const endTimeString = moment(classEnd(validDates[0])).tz(tz).format("HH:mm");

    const firstClass = validDates[0];
    const untilDateUTC = moment(validDates[9]).utc().format("YYYYMMDDTHHmmss[Z]");

    // 2. Generate Google Calendar Recurring Event (RRULE)
    let sharedMeetLink = "https://meet.google.com"; 
    let googleEventId = null;
    let htmlLink = "";
    const className = admission.stage3_Recommendation?.classEquivalent || "Induction Class";

    try {
      if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
        const auth = new google.auth.JWT({
          email: process.env.GOOGLE_CLIENT_EMAIL,
          key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
          scopes: ['https://www.googleapis.com/auth/calendar'],
          subject: 'admin@curiousteamlearning.com'
        });
        const calendar = google.calendar({ version: 'v3', auth });
        
        // Build Recurrence Rule: Daily, skip weekends, stop after the 10th valid class
        let recurrenceRule = [`RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;UNTIL=${untilDateUTC}`];
        if (holidayExDates.length > 0) {
          recurrenceRule.push(`EXDATE;TZID=${tz}:${holidayExDates.join(",")}`);
        }

        // 🚨 THE FIX: Format strictly as local times without 'Z'
        const startLocal = moment(firstClass).tz(tz).format("YYYY-MM-DDTHH:mm:ss");
        const endLocal = moment(classEnd(firstClass)).tz(tz).format("YYYY-MM-DDTHH:mm:ss");

        const eventPayload = {
          summary: `[CLASS] ${className} - ${parent.name}`,
          description: `**10-Day Induction Phase**\n\nStudent: ${admission.stage4_ClassesBegin?.studentName || parent.name}\nTeacher: ${teacher.name}\nPathway: ${admission.stage3_Recommendation?.recommendedPathway || "Standard"}`,
          start: { dateTime: startLocal, timeZone: tz },
          end: { dateTime: endLocal, timeZone: tz },
          recurrence: recurrenceRule,
          attendees: [{ email: parent.email }, { email: teacher.email }],
          conferenceData: { createRequest: { requestId: Math.random().toString(36).substring(7), conferenceSolutionKey: { type: "hangoutsMeet" } } }
        };

        const googleRes = await calendar.events.insert({
          calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary',
          resource: eventPayload,
          sendUpdates: 'all',
          conferenceDataVersion: 1
        });
        
        if (googleRes.data.hangoutLink) sharedMeetLink = googleRes.data.hangoutLink;
        googleEventId = googleRes.data.id;
        htmlLink = googleRes.data.htmlLink;
      }
    } catch (gErr) {
      console.error("GCal Recurring Event Error:", gErr.message || gErr);
    }

    const newMasterEvent = new Event({
      title: `${className} - ${parent.name}`,
      date: firstClass,
      type: "class",
      color: "bg-brand-blue",
      user: teacher._id,
      googleEventId: googleEventId,
      meetLink: sharedMeetLink,
      htmlLink: htmlLink,
      guests: [parent.username],
      occurrences: validDates // so every one of the 10 classes gets a reminder (CR2)
    });
    await newMasterEvent.save();

    // 3. Since your system syncs natively from Google Calendar, we ONLY track status in Admission
    admission.stage4_ClassesBegin.assignedClassroomId = teacherUsername; 
    admission.stage4_ClassesBegin.classesStartDate = validDates[0];
    // Map the 10 dates to local schema just so the UI has them immediately before sync finishes
    // Full refund window = the first 5 class days: ends when the 5th class ends (PAY3)
    admission.stage4_ClassesBegin.refundWindowEndsAt = classEnd(validDates[4]);
    admission.stage4_ClassesBegin.status = "started";
    admission.stage4_ClassesBegin.meetLink = sharedMeetLink; 

    admission.stage4_ClassesBegin.scheduledClasses = validDates.map(d => ({
      date: d, 
      endDate: classEnd(d),
      startTime: startTimeString, 
      endTime: endTimeString, 
      timeZone: tz,
      status: "scheduled",
      eventId: newMasterEvent._id 
    }));
    
    await admission.save();

    // AD14: remove the replaced schedule from Google (guests are told) and the calendars
    if (oldEventIds.length > 0) {
      try {
        const oldEvents = await Event.find({ _id: { $in: oldEventIds } });
        const calendar = calendarClient();
        for (const ev of oldEvents) {
          if (ev.googleEventId && calendar) {
            try {
              await calendar.events.delete({ calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary', eventId: ev.googleEventId, sendUpdates: 'all' });
            } catch (gErr) {
              const code = gErr?.code || gErr?.response?.status;
              if (code !== 404 && code !== 410) console.error("Old schedule Google delete failed:", gErr.message);
            }
          }
        }
        await Event.deleteMany({ _id: { $in: oldEventIds } });
      } catch (cleanErr) {
        console.error("Old schedule cleanup failed:", cleanErr.message);
      }
    }
    
    // ==========================================
    // 🚨 EXPERT-CONNECT: AUTO-LINK PARENT & TEACHER
    // ==========================================
    try {
      // 1. Verify the parent so they have full access to the Community Hub
      if (!parent.isVerifiedParent) {
        parent.isVerifiedParent = true;
        await parent.save();
      }

      // 2. Check if any previous connection exists (in either direction) to prevent duplicate key crashes
      let chatConnection = await ConnectionRequest.findOne({
        $or: [
          { sender: parent._id, receiver: teacher._id },
          { sender: teacher._id, receiver: parent._id }
        ]
      });

      const welcomeMessage = {
        sender: teacher._id, // Make it look like the teacher sent the first message!
        text: `👋 Hello ${parent.name}! I will be your teacher for the upcoming induction classes. Feel free to message me here if you have any questions before we begin!`
      };

      if (chatConnection) {
        // Resurrect and force-approve existing connection
        chatConnection.status = "accepted";
        chatConnection.messages.push(welcomeMessage);
        await chatConnection.save();
      } else {
        // Create a brand new active connection
        chatConnection = new ConnectionRequest({
          sender: parent._id,
          receiver: teacher._id,
          status: "accepted",
          message: "Automated connection established for your upcoming induction classes.",
          messages: [welcomeMessage]
        });
        await chatConnection.save();
      }

      // 3. Silently trigger their UI to update so the chat bubble appears instantly
      if (req.app && req.app.get("io")) {
        req.app.get("io").to(parent.username).emit("force-refresh-circle");
        req.app.get("io").to(teacher.username).emit("force-refresh-circle");
      }
    } catch (chatErr) {
      console.error("Auto-Connect Error (Non-Fatal):", chatErr.message);
      // We log it but don't crash the schedule generation!
    }

    res.status(200).json({ message: "Recurring schedule successfully pushed to Google Calendar!", admission });
  } catch (error) {
    console.error("Schedule generation failed:", error);
    res.status(500).json({ error: "Failed to generate schedule." });
  }
});

// ==========================================
// 2. FETCH PAST MEETINGS & RECORDINGS FOR PARENT
// ==========================================
router.get("/api/parent/past-recordings", authenticate, async (req, res) => {
  try {
    const parentUsername = req.user.username;
    
    // Fetch Meetings from Booking schema
    const pastBookings = await Booking.find({ 
      parent: req.user._id,
      $or: [ { status: "completed" }, { "attachments.0": { $exists: true } } ]
    }).sort({ date: -1 }).limit(10);

    // Fetch Classes from Event schema (where parent is a guest)
    const pastEvents = await Event.find({
      guests: parentUsername,
      $or: [ { date: {$lt: new Date() } }, { "attachments.0": { $exists: true } } ]
    }).sort({ date: -1 }).limit(10);

    // Google adds each class recording to its own calendar event, so read them from there
    const googleEvents = pastEvents.some(e => e.type === "class" && e.googleEventId)
      ? await req.app.get("getGoogleEvents")()
      : [];

    // Merge and format
    const allRecords = [
      ...pastBookings.map(b => ({ id: b._id, title: b.title, date: b.date, type: b.type, attachments: b.attachments || [] })),
      ...pastEvents.flatMap(e => recordingRows(e, googleEvents))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    res.status(200).json(allRecords);
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch recordings." });
  }
});

// ==========================================
// 2. PARENT REQUESTS TIME/DATE CHANGE (PER CLASS)
// ==========================================
router.post("/api/parent/request-class-change/:classId", authenticate, async (req, res) => {
  try {
    const { requestedDate, requestedStartTime, reason } = req.body;

    // The parent typed the date/time in their own zone; save the requested start as UTC
    const tz = tzUtil.pickTimeZone(req.timeZone, req.body.timeZone, req.user.timeZone);
    const requestedMoment = tzUtil.zonedDateTime(requestedDate, requestedStartTime, tz);
    if (!requestedMoment) {
      return res.status(400).json({ error: "Please give a valid date and time." });
    }
    if (!requestedMoment.isAfter(moment())) {
      return res.status(400).json({ error: "Cannot request a time in the past." });
    }
    
    const admission = await Admission.findOneAndUpdate(
      { "stage4_ClassesBegin.scheduledClasses._id": req.params.classId, parent: req.user._id },
      {
        $set: {
          "stage4_ClassesBegin.scheduledClasses.$.rescheduleRequest": {
            isPending: true,
            requestedDate: requestedMoment.toDate(),
            requestedStartTime: requestedMoment.format("HH:mm"),
            timeZone: tz,
            reason: String(reason || "").slice(0, 1000)
          }
        }
      },
      { returnDocument: "after" }
    );
    if (!admission) return res.status(404).json({ error: "Class not found." });

    // 🚨 Notify Counselor
    if (admission.assignedCounselor && req.app && req.app.get("io")) {
      await sendAutoNotification(
        req.app, admission.assignedCounselor, 
        `🗓️ Reschedule Request: ${req.user.name} requested a schedule change.`, 
        "admissions-desk", req.user.username
      );
    }

    res.status(200).json({ message: "Reschedule request submitted to counselor." });
  } catch (error) {
    res.status(500).json({ error: "Failed to submit request." });
  }
});

// ==========================================
// 3. COUNSELOR UPDATES INDIVIDUAL CLASS (SYNC TO GCAL)
// ==========================================
router.put("/api/counselor/update-single-class/:admissionId/:classId", authenticate, async (req, res) => {
  try {
    const { newDate, newStartTime, newEndTime } = req.body;

    // AD6: the date and times are wall clock in the counselor's own time zone
    // (sent by the browser). Build UTC from that zone, never from the server's clock.
    const counselorProfile = await Counselor.findOne({ user: req.user._id }).select("timeZone");
    const tz = tzUtil.pickTimeZone(req.timeZone, req.body.timeZone, counselorProfile?.timeZone);

    const startMoment = tzUtil.zonedDateTime(newDate, newStartTime, tz);
    let endMoment = tzUtil.zonedDateTime(newDate, newEndTime, tz);
    if (!startMoment || !endMoment) {
      return res.status(400).json({ error: "Please give a valid date, start time and end time." });
    }
    // An end time "before" the start means the class runs past midnight (e.g. 11 PM - 1 AM),
    // which happens for families in far-away time zones.
    if (!endMoment.isAfter(startMoment)) {
      endMoment = tzUtil.zonedDateTime(startMoment.clone().add(1, "day").format("YYYY-MM-DD"), newEndTime, tz);
    }
    const lengthMinutes = endMoment.diff(startMoment, "minutes");
    if (lengthMinutes <= 0 || lengthMinutes > 8 * 60) {
      return res.status(400).json({ error: "A class must be between 1 minute and 8 hours long." });
    }
    if (!startMoment.isAfter(moment())) {
      return res.status(400).json({ error: "Cannot schedule classes in the past." });
    }

    const finalDate = startMoment.toDate();
    const finalEndDate = endMoment.toDate();

    const admissionBeforeUpdate = await Admission.findOne({ _id: req.params.admissionId });
    if (!admissionBeforeUpdate) return res.status(404).json({ error: "Admission not found." });
    
    const oldClass = admissionBeforeUpdate.stage4_ClassesBegin.scheduledClasses.find(c => c._id.toString() === req.params.classId);
    if (!oldClass) return res.status(404).json({ error: "Class not found." });
    
    const oldDateUTC = oldClass.date; 

    // 3. Update Admission subdocument & Clear Pending Request
    let admission = await Admission.findOneAndUpdate(
      { _id: req.params.admissionId, "stage4_ClassesBegin.scheduledClasses._id": req.params.classId },
      {
        $set: {
          "stage4_ClassesBegin.scheduledClasses.$.date": finalDate,
          "stage4_ClassesBegin.scheduledClasses.$.endDate": finalEndDate,
          "stage4_ClassesBegin.scheduledClasses.$.startTime": startMoment.format("HH:mm"),
          "stage4_ClassesBegin.scheduledClasses.$.endTime": endMoment.format("HH:mm"),
          "stage4_ClassesBegin.scheduledClasses.$.timeZone": tz,
          "stage4_ClassesBegin.scheduledClasses.$.rescheduleRequest.isPending": false 
        }
      },
      { returnDocument: "after" }
    ).populate("parent");

    // 🚨 NEW: Re-sort the classes chronologically in the database
    admission.stage4_ClassesBegin.scheduledClasses.sort((a, b) => new Date(a.date) - new Date(b.date));
    
    // 🚨 NEW: Auto-adjust the Start Date (Day 1) and Guarantee Window (Day 5) based on the new order
    if (admission.stage4_ClassesBegin.scheduledClasses.length > 0) {
      admission.stage4_ClassesBegin.classesStartDate = admission.stage4_ClassesBegin.scheduledClasses[0].date;
      if (admission.stage4_ClassesBegin.scheduledClasses.length >= 5) {
         const fifth = admission.stage4_ClassesBegin.scheduledClasses[4];
         admission.stage4_ClassesBegin.refundWindowEndsAt = fifth.endDate || fifth.date;
      }
    }
    
    // Save the freshly sorted and adjusted array back to MongoDB
    admission.markModified("stage4_ClassesBegin.scheduledClasses");
    await admission.save();

    // 🚨 This will now work because `eventId` exists!
    if (oldClass.eventId) {
      const masterEvent = await Event.findById(oldClass.eventId);

      // Move this class in the reminder list too, so the reminder fires at the new time
      if (masterEvent && Array.isArray(masterEvent.occurrences) && masterEvent.occurrences.length) {
        const oldMs = new Date(oldDateUTC).getTime();
        masterEvent.occurrences = masterEvent.occurrences
          .map((d) => (new Date(d).getTime() === oldMs ? finalDate : d))
          .sort((a, b) => new Date(a) - new Date(b));
        masterEvent.remindedOccurrences = (masterEvent.remindedOccurrences || [])
          .filter((d) => new Date(d).getTime() !== finalDate.getTime());
        masterEvent.date = masterEvent.occurrences[0];
        await masterEvent.save().catch((e) => console.error("Reminder list update failed:", e.message));
      }
      
      if (masterEvent && masterEvent.googleEventId) {
        try {
          if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
            const auth = new google.auth.JWT({
              email: process.env.GOOGLE_CLIENT_EMAIL,
              key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
              scopes: ['https://www.googleapis.com/auth/calendar'],
              subject: 'admin@curiousteamlearning.com'
            });
            const calendar = google.calendar({ version: 'v3', auth });
            
            const instancesRes = await calendar.events.instances({
              calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary',
              eventId: masterEvent.googleEventId,
            });

            const instanceToUpdate = instancesRes.data.items.find(inst => {
              // 🚨 FIX: Match the CURRENT start time of the instance, ignoring historical original times
              const instStart = inst.start?.dateTime || inst.start?.date; 
              return new Date(instStart).getTime() === new Date(oldDateUTC).getTime();
            });

            if (instanceToUpdate) {
              // Local wall clock + its zone, so Google shows each guest their own time
              const newStartStr = startMoment.format("YYYY-MM-DDTHH:mm:ss");
              const newEndStr = endMoment.format("YYYY-MM-DDTHH:mm:ss");

              await calendar.events.update({
                calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary',
                eventId: instanceToUpdate.id,
                resource: {
                  ...instanceToUpdate,
                  start: { dateTime: newStartStr, timeZone: tz },
                  end: { dateTime: newEndStr, timeZone: tz }
                }
              });
            }
          }
        } catch (gErr) {
          console.error("GCal Update Error:", gErr.message || gErr);
        }
      }
    }

    // Show the parent their own time (zone saved from their browser), not the counselor's
    const parentTz = tzUtil.pickTimeZone(admission.parent?.timeZone, tz);
    const newDateText = tzUtil.formatDateIn(finalDate, parentTz);
    const newTimeText = tzUtil.formatTimeRangeIn(finalDate, finalEndDate, parentTz);

    if (req.app && req.app.get("io") && admission.parent) {
      await sendAutoNotification(
        req.app, admission.parent._id, 
        `✅ Schedule Update: Your class has been moved to ${newDateText}, ${newTimeText}.`, 
        "homeschool-application", "System"
      );
    }

    // 🚨 FIXED: Removed "req." from transporter
    if (transporter && admission.parent?.email) {
      const mailOptions = {
        from: process.env.EMAIL,
        to: admission.parent.email,
        subject: "Class Schedule Updated - CuTe Learning",
        html: `<div style="font-family: Arial; padding: 20px;">
                 <h2>Class Schedule Update</h2>
                 <p>Hello ${admission.parent.name},</p>
                 <p>Your induction class schedule has been updated. Here are your new class details:</p>
                 <div style="background-color: #f8fafc; padding: 15px; border-radius: 10px; margin: 15px 0;">
                   <p style="margin: 0 0 10px 0;"><strong>New Date:</strong> ${newDateText}</p>
                   <p style="margin: 0;"><strong>New Time:</strong> ${newTimeText}</p>
                 </div>
               </div>`,
      };
      transporter.sendMail(mailOptions, (err) => {
        if (err) console.error("Failed to send schedule update email:", err);
        else console.log(`✅ Schedule update email sent to ${admission.parent.email}`);
      });
    }

    res.status(200).json({ message: "Class updated and synced with calendar!", admission });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to update class." });
  }
});

// ==========================================
// STAGE 4: COUNSELOR ADVANCES TO STAGE 5
// ==========================================
router.put("/api/counselor/complete-stage4/:admissionId", authenticate, async (req, res) => {
    try {
        const admission = await Admission.findByIdAndUpdate(req.params.admissionId, 
            { $set: { admissionStage: 5, "stage4_ClassesBegin.status": "completed" } },
            { returnDocument: "after" }
        );
        if (!admission) return res.status(404).json({ error: "Admission not found." });
        res.status(200).json({ message: "Moved to Stage 5: Confirmation!", admission });
    } catch (error) {
        res.status(500).json({ error: "Failed to complete Stage 4." });
    }
});

// ==========================================
// STAGE 4: PARENT AUTOSAVES PREFERENCES
// ==========================================
router.put("/api/parent/stage4-preferences", authenticate, async (req, res) => {
  try {
    const { studentName, preferredStartTime, preferredEndTime, additionalNotes } = req.body;
    
    await Admission.findOneAndUpdate(
      { parent: req.user._id },
      {
        $set: {
          "stage4_ClassesBegin.studentName": studentName,
          "stage4_ClassesBegin.preferredStartTime": preferredStartTime,
          "stage4_ClassesBegin.preferredEndTime": preferredEndTime,
          // Zone the parent typed these times in (counselor desk converts them)
          "stage4_ClassesBegin.preferredTimeZone": tzUtil.pickTimeZone(req.timeZone, req.user.timeZone),
          "stage4_ClassesBegin.additionalNotes": additionalNotes
        }
      }
    );
    res.status(200).json({ message: "Preferences auto-saved" });
  } catch (error) {
    console.error("Autosave Error:", error);
    res.status(500).json({ error: "Failed to save preferences" });
  }
});

// ==========================================
// COUNSELOR: AUTO-SAVE STAGE 4 EDITS
// ==========================================
router.put("/api/counselor/autosave-stage4/:admissionId", authenticate, async (req, res) => {
  try {
    const { classesStartDate, meetLink } = req.body;

    // AD15: only the fields that were sent are changed
    const update = {};
    if (classesStartDate !== undefined) {
      const d = classesStartDate ? new Date(classesStartDate) : null;
      if (d && Number.isNaN(d.getTime())) return res.status(400).json({ error: "Invalid start date." });
      update["stage4_ClassesBegin.classesStartDate"] = d;
    }
    if (meetLink !== undefined) update["stage4_ClassesBegin.meetLink"] = String(meetLink || "").trim();
    if (Object.keys(update).length === 0) return res.status(200).json({ message: "Nothing to save." });

    const admission = await Admission.findByIdAndUpdate(req.params.admissionId, { $set: update }, { returnDocument: "after" });
    if (!admission) return res.status(404).json({ error: "Admission not found." });
    res.status(200).json({ message: "Stage 4 autosaved securely." });
  } catch (error) {
    res.status(500).json({ error: "Failed to autosave stage 4." });
  }
});


// ==========================================
// STAGE 5: TOGGLE ONBOARDING CHECKLIST
// ==========================================
router.put("/api/counselor/stage5-checklist/:admissionId", authenticate, async (req, res) => {
  try {
    const { field, value } = req.body;
    
    // Allowed fields to prevent unauthorized schema modifications
    const allowedFields = [
      "documentsVerified", 
      "enrollmentFormCompleted", 
      "internalOnboardingDone", 
      "studentProfileCreated",
      "feePaid"
    ];

    if (!allowedFields.includes(field)) {
      return res.status(400).json({ error: "Invalid checklist field." });
    }

    const updatePath = `stage5_Confirmation.${field}`;
    const admission = await Admission.findByIdAndUpdate(
      req.params.admissionId,
      { $set: { [updatePath]: !!value } },
      { returnDocument: "after" }
    );
    if (!admission) return res.status(404).json({ error: "Admission not found." });

    res.status(200).json({ message: "Checklist updated securely.", admission });
  } catch (error) {
    console.error("Checklist Update Error:", error);
    res.status(500).json({ error: "Failed to update checklist." });
  }
});

// ==========================================
// STAGE 5: ADVANCE TO STAGE 6 (OBSERVATION)
// ==========================================
router.put("/api/counselor/complete-stage5/:admissionId", authenticate, async (req, res) => {
  try {
    const admission = await Admission.findById(req.params.admissionId);
    if (!admission) return res.status(404).json({ error: "Admission not found." });
    
    // Ensure all checklist items are true before allowing advancement
    const s5 = admission.stage5_Confirmation || {};
    if (!s5.documentsVerified || !s5.enrollmentFormCompleted || !s5.internalOnboardingDone || !s5.studentProfileCreated) {
      return res.status(400).json({ error: "Please complete all onboarding checklist items first." });
    }

    admission.admissionStage = 6;
    await admission.save();

    if (req.app && req.app.get("io") && admission.parent) {
      await sendAutoNotification(
        req.app, admission.parent, 
        `🎓 Official Enrollment Complete! Welcome to the CuTe Learning family.`, 
        "homeschool-application", "System"
      );
    }

    res.status(200).json({ message: "Student officially enrolled! Moved to Stage 6.", admission });
  } catch (error) {
    console.error("Complete Stage 5 Error:", error);
    res.status(500).json({ error: "Failed to complete onboarding." });
  }
});

// ==========================================
// STAGE 5: AUTO-SAVE STUDENT ENROLLMENT DRAFT
// ==========================================
router.put("/api/parent/stage5-draft", authenticate, async (req, res) => {
  try {
    const { studentName, studentUsername, studentEmail, studentDob } = req.body;
    const parentId = req.userId || req.user._id;

    const admission = await Admission.findOneAndUpdate(
      { parent: parentId },
      {
        $set: {
          "stage5_Confirmation.draftStudentDetails.studentName": studentName,
          "stage5_Confirmation.draftStudentDetails.studentUsername": studentUsername,
          "stage5_Confirmation.draftStudentDetails.studentEmail": studentEmail,
          "stage5_Confirmation.draftStudentDetails.studentDob": studentDob,
        }
      },
      { returnDocument: "after" }
    );

    if (!admission) return res.status(404).json({ error: "Admission record not found." });
    res.status(200).json({ message: "Draft saved.", admission });
  } catch (error) {
    console.error("Stage 5 Draft Save Error:", error);
    res.status(500).json({ error: "Failed to save draft." });
  }
});

// ==========================================
// STAGE 5: PARENT CREATES STUDENT ACCOUNT (WITH SMART LINKING & CALENDAR INVITE)
// ==========================================
router.post("/api/parent/create-student-account", authenticate, async (req, res) => {
  const { name, username, email, password, dob } = req.body;
  const parentId = req.userId || req.user._id;

  if (!email || typeof email !== "string") return res.status(400).json({ error: "Email is required." });

  try {
    const parentUser = await User.findById(parentId);
    if (!parentUser) return res.status(404).json({ error: "Parent account not found." });
    const cleanEmail = email.toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email." });
    }
    if (cleanEmail === String(parentUser.email || "").toLowerCase()) {
       return res.status(400).json({ error: "Please use an email distinct from your Parent account." });
    }

    // Only a parent with an admission in progress (classes stage or later) can add a student
    const parentAdmission = await Admission.findOne({ parent: parentId }).select("admissionStage stage5_Confirmation.studentUser");
    if (!parentAdmission || parentAdmission.admissionStage < 4) {
      return res.status(400).json({ error: "Student accounts are created after enrollment." });
    }

    // AD7: the parent must have just verified this email with the OTP sent to it (the form's
    // "Verify" step). That proves the family controls the inbox before we create or link it.
    const verifiedMark = await OTP.findOne({ email: emailVerifiedKey(cleanEmail) });
    if (!verifiedMark) {
      return res.status(403).json({
        error: "Please verify the student's email with the code we send to it (it's valid for 15 minutes), then try again.",
        needsEmailVerification: true,
      });
    }

    const existingStudent = await User.findOne({ email: cleanEmail });
    let studentUser;

    // 1 & 2. Link an existing account (AD7: only after the email OTP above) or create one.
    // Anyone can become a student, teachers and staff included (owner, Dec 17): the role
    // switches to Student and can be switched back by an admin. Admin/staff flags are untouched.
    if (existingStudent) {
      if (String(existingStudent.role || "") !== "Student") existingStudent.role = "Student";
      existingStudent.isEmailVerified = true;
      await existingStudent.save(); // their existing password is kept
      studentUser = existingStudent;
    } else {
      if (!name || !username || typeof password !== "string" || password.length < 6) {
        return res.status(400).json({ error: "Name, username and a password of at least 6 characters are required." });
      }
      const usernameExist = await User.findOne({ username });
      if (usernameExist) return res.status(409).json({ error: "Username already exists." });

      const newStudent = new User({
        name, username, email: cleanEmail, password, dob, role: "Student", isEmailVerified: true,
        ...agreedNow() // the parent ticks it on this form
      });
      await newStudent.save();
      studentUser = newStudent;

      try {
        const admins = await User.find({ isAdmin: true });
        const notifyPromises = admins.map((admin) => 
          sendAutoNotification(req.app, admin._id, `🎓 New Student Enrolled: ${newStudent.name} (@${newStudent.username})`, "manage-users", newStudent.username)
        );
        await Promise.all(notifyPromises);
      } catch (err) {}

      try {
        const welcomeHtml = welcomeTemplate(newStudent.name || newStudent.username);
        transporter.sendMail({
          from: process.env.EMAIL,
          to: newStudent.email,
          subject: "Welcome to Curious Team Learning! 🚀 Your Student Account is Ready",
          html: welcomeHtml 
        });
      } catch (err) {}
    }

    await OTP.deleteMany({ email: emailVerifiedKey(cleanEmail) }); // one use

    // 3. Update Admission Stage 5 Checklist AND populate the Stage 4 Classes
    const admission = await Admission.findOneAndUpdate(
      { parent: parentId },
      { 
        $set: { 
          "stage5_Confirmation.enrollmentFormCompleted": true,
          "stage5_Confirmation.studentProfileCreated": true,
          "stage5_Confirmation.studentUser": studentUser._id // the student is now tied to this family's admission
        } 
      },
      { returnDocument: "after" }
    ).populate("stage4_ClassesBegin.scheduledClasses.eventId"); // 🚨 Populates the event to get the Google Calendar ID

    // ==========================================
    // 🚨 NEW: GOOGLE CALENDAR INVITATION LOGIC (Using your JWT Auth)
    // ==========================================
    try {
      if (admission?.stage4_ClassesBegin?.scheduledClasses?.length > 0) {
        
        if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
          // 🚨 EXACT SAME AUTH METHOD YOU USED EARLIER
          const auth = new google.auth.JWT({
            email: process.env.GOOGLE_CLIENT_EMAIL,
            key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
            scopes: ['https://www.googleapis.com/auth/calendar'],
            subject: 'admin@curiousteamlearning.com'
          });
          const calendar = google.calendar({ version: 'v3', auth }); 

          // Extract unique Google Event IDs
          const googleEventIds = [...new Set(
            admission.stage4_ClassesBegin.scheduledClasses
              .map(cls => cls.eventId?.googleEventId || cls.googleEventId)
              .filter(Boolean)
          )];

          const invitePromises = googleEventIds.map(async (gEventId) => {
            // 1. Fetch current event to preserve existing attendees
            const event = await calendar.events.get({
              calendarId: "primary", 
              eventId: gEventId,
            });

            const currentAttendees = event.data.attendees || [];
            
            // 2. Check if student is already in the list to prevent duplicates
            const alreadyInvited = currentAttendees.some(a => a.email === cleanEmail);
            
            if (!alreadyInvited) {
              currentAttendees.push({ email: cleanEmail });
              
              // 3. Patch the event with the new attendees list
              return calendar.events.patch({
                calendarId: "primary",
                eventId: gEventId,
                sendUpdates: "all", // 🚨 Triggers Google to email the student!
                requestBody: {
                  attendees: currentAttendees,
                },
              });
            }
          });

          await Promise.all(invitePromises);
          console.log(`Successfully synced ${cleanEmail} to Google Calendar events.`);
        }
      }
    } catch (gcalError) {
      console.error("Google Calendar Sync Error (Non-Fatal):", gcalError.message || gcalError);
    }

    // 4. Return Final Success
    return res.status(201).json({ 
      message: existingStudent ? "Existing student account found and securely linked!" : "Student account created and linked successfully.",
      admission 
    });

  } catch (error) {
    console.error("Create/Link Student Error:", error);
    res.status(500).json({ error: "Failed to process student account." });
  }
});

router.put("/api/counselor/complete-stage6/:admissionId", authenticate, async (req, res) => {
    try {
        const { teacherBaselineNotes } = req.body; // 🚨 Extract the notes!
        
        const admission = await Admission.findByIdAndUpdate(req.params.admissionId, 
            { 
              $set: { 
                admissionStage: 7, 
                "stage6_Observation.completedAt": new Date(),
                "stage6_Observation.firstParentReportGenerated": true,
                "stage6_Observation.teacherBaselineNotes": teacherBaselineNotes // 🚨 Save them!
              } 
            },
            { returnDocument: "after" }
        );
        if (!admission) return res.status(404).json({ error: "Admission not found." });
        res.status(200).json({ message: "Induction complete! Student is fully enrolled.", admission });
    } catch (error) {
        res.status(500).json({ error: "Failed to complete Stage 6." });
    }
});

module.exports = router;