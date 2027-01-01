const cron = require('node-cron');
const { google } = require("googleapis");
const Event = require('../models/eventSchema'); 
const Booking = require("../models/bookingSchema");
const User = require("../models/userSchema");
const Admission = require("../models/Admission");
const sendAutoNotification = require('./notify');
const Post = require('../models/postSchema');
const Blog = require('../models/blogSchema');
const SocialConnection = require('../models/SocialConnection');

// 🚨 IMPORT YOUR NEW MODULAR PUBLISHERS HERE
const { publishToLinkedIn, publishToFacebook, notifySocialFailure } = require('./publishers');
const { runBrochureFollowUps } = require('./brochureFollowUp');
const { syncMetaLeads } = require('./metaLeads');
const { indexMissingPosts } = require('./feedEngine');
const { syncYouTubeVideos } = require('./youtubeSync');
const { syncLinkedInVideoSchedule, postDueLinkedInVideos } = require('./linkedinPageVideos');
const Problem = require('../models/problemSchema');
const { dayKey } = require('./problemTrend');
const { closeExpiredRecordings } = require('./recordingLinks');

// ==========================================
// HELPER: ATTENDANCE NOT CONFIRMED
// The Meet API can miss people (joined by phone, from another Google account,
// under a nickname...), so a call is never marked "missed" automatically.
// The counselor is asked once to confirm it by hand on the Admissions Desk.
// ==========================================
const askCounselorToConfirm = async (booking, app) => {
  booking.attendanceChecked = true;
  await booking.save();

  if (!booking.counselor) return;
  const parentName = booking.parent?.name || booking.parent?.username || "the parent";
  await sendAutoNotification(
    app, booking.counselor,
    `🕵️ We couldn't confirm from Google Meet that ${parentName} joined "${booking.title || "the call"}". Please mark it as completed or missed.`,
    "admissions-desk", "System"
  );
};

// Meet codes look like abc-defg-hij. Fallback links (plain meet.google.com) have none.
const getMeetCode = (link) => {
  const match = String(link || "").match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
  return match ? match[1].toLowerCase() : null;
};

const normalizeName = (name) => String(name || "").toLowerCase().replace(/\s+/g, " ").trim();

// Does this Meet participant look like the booking's parent?
const isParentParticipant = (participant, parent) => {
  if (!parent) return false;
  const parentEmail = String(parent.email || "").toLowerCase().trim();
  const parentName = normalizeName(parent.name);

  const guestEmail = String(participant.signedinUser?.user?.email || "").toLowerCase().trim();
  if (guestEmail && parentEmail && guestEmail === parentEmail) return true;

  const guestName = normalizeName(
    participant.signedinUser?.displayName || participant.anonymousUser?.displayName
  );
  if (!guestName || parentName.length < 3) return false;
  return guestName.includes(parentName) || (guestName.length >= 3 && parentName.includes(guestName));
};

// Discovery call attended: open Stage 2 on the parent's Admission (not on the User)
const unlockStage2AfterDiscovery = async (booking, app) => {
  const parentId = booking.parent._id;
  const admission = await Admission.findOne({ parent: parentId }).select("admissionStage assignedCounselor");

  if (admission && admission.admissionStage > 1) return; // already past Stage 1

  const update = {
    admissionStage: 2,
    "stage1_Discovery.completedAt": new Date(),
  };
  if (!admission?.assignedCounselor && booking.counselor) update.assignedCounselor = booking.counselor;

  if (admission) {
    await Admission.updateOne({ _id: admission._id }, { $set: update });
  } else {
    await Admission.create({ parent: parentId, ...update });
  }

  await sendAutoNotification(
    app, parentId,
    `🎉 Discovery Call complete! Step 2: Assessment is now unlocked.`,
    "homeschool-application", "System"
  );
};

// ==========================================
// TASK 1: GOOGLE MEET ATTENDANCE CHECKER
// ==========================================
const checkAttendanceAndUnlockStep2 = async (app) => {
  console.log("🕵️‍♂️ Running Google Meet Attendance Check...");

  try {
    const bufferTime = new Date(Date.now() - 45 * 60 * 1000); // 30 min meeting + 15 min API buffer
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000); 

    const pendingCalls = await Booking.find({
      status: "scheduled",
      attendanceChecked: { $ne: true },
      date: { $lte: bufferTime, $gte: twoDaysAgo } 
    }).populate({ path: "parent", model: User, select: "name username email" });

    if (pendingCalls.length === 0) return;

    const auth = new google.auth.JWT({
      email: process.env.GOOGLE_CLIENT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/meetings.space.readonly'],
      subject: 'admin@curiousteamlearning.com'
    });
    
    const meet = google.meet({ version: 'v2', auth });

    for (const booking of pendingCalls) {
      const meetCode = getMeetCode(booking.meetLink);
      if (!meetCode || !booking.parent) continue; // no real Meet link: the counselor marks it by hand

      try {
        const recordsRes = await meet.conferenceRecords.list({
          filter: `space.meeting_code = "${meetCode}"`
        });

        const records = recordsRes.data.conferenceRecords || [];
        let parentAttended = false;

        for (const record of records) {
          const participantsRes = await meet.conferenceRecords.participants.list({
            parent: record.name
          });

          const participants = participantsRes.data.participants || [];
          if (participants.some((p) => isParentParticipant(p, booking.parent))) {
            parentAttended = true;
            break;
          }
        }

        if (parentAttended) {
          console.log(`✅ [ATTENDED] ${booking.parent.name} verified via Google Meet API (${booking.type}).`);
          
          booking.status = "completed";
          booking.completedBy = "auto_attendance";
          booking.attendanceChecked = true;
          await booking.save();

          if (!booking.type || booking.type === "discovery_call") {
            await unlockStage2AfterDiscovery(booking, app);
          }
        } else {
          console.log(`❔ [UNCONFIRMED] ${booking.parent.name} not found in Meet records; asking the counselor.`);
          await askCounselorToConfirm(booking, app);
        }

      } catch (meetApiError) {
        // API trouble is not a no-show: leave the booking for the next run
        console.error(`Error checking Meet API for booking ${booking._id}:`, meetApiError.message);
      }
    }
  } catch (error) {
    console.error("Attendance Cron Error:", error);
  }
};

// ==========================================
// MASTER SCHEDULER EXPORT
// ==========================================
// Sends one class reminder to the event's creator and every guest
const sendEventReminder = async (app, event, startsAt) => {
  const minutes = event.reminderMinutes ?? 15;
  const message = minutes === 0
    ? `"${event.title}" is starting right now!`
    : `Reminder: "${event.title}" starts in ${minutes} minutes!`;

  const recipients = new Set([String(event.user)]);
  const guests = (event.guests || []).filter((g) => typeof g === "string" && g.trim());
  if (guests.length > 0) {
    const guestUsers = await User.find({
      $or: [{ username: { $in: guests } }, { email: { $in: guests.map((g) => g.toLowerCase()) } }]
    }).select("_id");
    guestUsers.forEach((u) => recipients.add(String(u._id)));
  }
  for (const id of recipients) {
    await sendAutoNotification(app, id, message, '/dashboard?view=schedule', 'System')
      .catch((err) => console.error("Reminder send failed:", err.message));
  }
};

// Warns users 7 days and 1 day before their LinkedIn connection runs out, and once when it has
const remindLinkedInExpiry = async (app) => {
  try {
    const now = Date.now();
    const soon = new Date(now + 7 * 24 * 60 * 60 * 1000);
    const connections = await SocialConnection.find({ provider: { $in: ['linkedin', 'linkedin_page'] }, tokenExpiresAt: { $ne: null, $lte: soon } });
    for (const conn of connections) {
      // A page connection with a refresh token is renewed by the server (utils/linkedinPageVideos.js)
      if (conn.provider === 'linkedin_page' && conn.refreshToken) continue;
      const what = conn.provider === 'linkedin_page' ? "LinkedIn page connection (used for the scheduled page videos)" : "LinkedIn connection";
      const msLeft = new Date(conn.tokenExpiresAt).getTime() - now;
      const stage = msLeft <= 0 ? "expired" : msLeft <= 24 * 60 * 60 * 1000 ? "1d" : "7d";
      if ((conn.expiryWarningsSent || []).includes(stage)) continue;
      const days = Math.max(1, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
      const message = stage === "expired"
        ? `🔗 Your ${what} has expired. Reconnect it in Integrations so posts keep going to LinkedIn.`
        : `🔗 Your ${what} ends in ${days} day${days === 1 ? "" : "s"}. Reconnect it in Integrations to keep posting.`;
      await SocialConnection.updateOne({ _id: conn._id }, { $addToSet: { expiryWarningsSent: stage } });
      await sendAutoNotification(app, conn.userId, message, 'integrations', 'System')
        .catch((err) => console.error("LinkedIn expiry reminder failed:", err.message));
    }
  } catch (err) {
    console.error("LinkedIn expiry check error:", err);
  }
};

const startAllCronJobs = (app) => {
  console.log("⏰ Master Cron Scheduler Initialized");

  // 1. EVENT REMINDERS (Runs every 1 minute)
  // Reminds the creator AND the guests (parents, students), for every class of a recurring series.
  cron.schedule('* * * * *', async () => {
    try {
      const now = new Date();

      // a) single events
      const upcomingEvents = await Event.find({
        reminderSent: false,
        date: { $gte: now },
        "occurrences.0": { $exists: false }
      });
      for (const event of upcomingEvents) {
        const reminderTime = new Date(event.date.getTime() - ((event.reminderMinutes ?? 15) * 60000));
        if (now < reminderTime) continue;
        // claim it first so two runs can't both send
        const claimed = await Event.updateOne({ _id: event._id, reminderSent: false }, { $set: { reminderSent: true } });
        if (claimed.modifiedCount === 0) continue;
        await sendEventReminder(app, event, event.date);
      }

      // b) recurring classes (e.g. the 10-day induction)
      const recurringEvents = await Event.find({ occurrences: { $elemMatch: { $gte: now } } });
      for (const event of recurringEvents) {
        const minutes = event.reminderMinutes ?? 15;
        const reminded = new Set((event.remindedOccurrences || []).map((d) => new Date(d).getTime()));
        const next = (event.occurrences || [])
          .map((d) => new Date(d))
          .filter((d) => d >= now && !reminded.has(d.getTime()))
          .sort((a, b) => a - b)[0];
        if (!next || now < new Date(next.getTime() - minutes * 60000)) continue;
        const claimed = await Event.updateOne(
          { _id: event._id, remindedOccurrences: { $ne: next } },
          { $push: { remindedOccurrences: next } }
        );
        if (claimed.modifiedCount === 0) continue;
        await sendEventReminder(app, event, next);
      }
    } catch (error) {
      console.error("Calendar Cron Job Error:", error);
    }
  });

  // 1b. LINKEDIN CONNECTION EXPIRY REMINDERS (daily, 10:00 IST)
  cron.schedule('30 4 * * *', () => { remindLinkedInExpiry(app); });

  // 1c. LINKEDIN PAGE VIDEOS: read schedule.csv from Drive every 15 min, post due clips every minute
  cron.schedule('*/15 * * * *', () => {
    syncLinkedInVideoSchedule().catch((err) => console.error('[LinkedIn page videos] schedule read failed:', err.message));
  });
  cron.schedule('* * * * *', () => { postDueLinkedInVideos(app); });

  // Close the links of class recordings opened for watching a few hours ago
  cron.schedule('*/10 * * * *', () => {
    closeExpiredRecordings().catch((err) => console.error("Closing recording links failed:", err.message));
  });

  // 1d. BOOKING MEET LINKS (every 5 min, AD9): create calendar events Google failed to
  // create at booking time, and copy real Meet links onto bookings still showing the fallback.
  cron.schedule('*/5 * * * *', async () => {
    try {
      const { syncBookingMeetLinks } = require('./bookingCalendarSync');
      const r = await syncBookingMeetLinks(app);
      if (r.linked || r.created) console.log(`📅 Booking sync: ${r.created} event(s) created, ${r.linked} link(s) filled`);
    } catch (err) {
      console.error("Booking calendar sync error:", err.message || err);
    }
  });

  // 1c. PAYMENT RE-CHECK (every 10 min, PAY3): if the parent closed the tab and PhonePe's
  // webhook never arrived, ask PhonePe directly. Paid -> Stage 4; old unpaid -> EXPIRED.
  cron.schedule('*/10 * * * *', async () => {
    try {
      const { recheckPendingOrders } = require('../router/paymentRoutes');
      const result = await recheckPendingOrders({ app });
      if (result.completed) console.log(`💳 Payment re-check: ${result.completed} payment(s) completed`);
    } catch (err) {
      console.error("Payment re-check error:", err.message || err);
    }
  });

  // 1f. FACEBOOK / INSTAGRAM AD LEADS (every 2 min): new ad form answers go to the CRM,
  // and admins get a notification and an email. Off until META_LEADS_TOKEN is set.
  cron.schedule('*/2 * * * *', () => { syncMetaLeads(app); });

  // 1e. YOUTUBE CLASS VIDEOS (every 3 hours, at :15): copy newly public channel videos for the
  // website's Real classes gallery, and rebuild the site once if anything changed.
  cron.schedule('15 */3 * * *', async () => {
    try {
      const r = await syncYouTubeVideos();
      if (r.skipped) return;
      if (r.added || r.updated || r.hidden) {
        console.log(`🎬 YouTube sync: ${r.added} new, ${r.updated} updated, ${r.hidden} hidden`);
        if (process.env.CLOUDFLARE_DEPLOY_WEBHOOK) {
          fetch(process.env.CLOUDFLARE_DEPLOY_WEBHOOK, { method: "POST" }).catch(console.error);
        }
      }
    } catch (err) {
      console.error("YouTube sync error:", err.message || err);
    }
  });

  // 1f. PROBLEMS WE SOLVE (daily, 3:00 AM IST): rebuild the website so its "Trending" order
  // (built into the pages for search engines) follows yesterday's visits. Skips quiet days.
  cron.schedule('30 21 * * *', async () => {
    try {
      const yesterday = dayKey(new Date(Date.now() - 86400000));
      const active = await Problem.exists({ status: 'published', 'daily.day': { $gte: yesterday } });
      if (active && process.env.CLOUDFLARE_DEPLOY_WEBHOOK) {
        fetch(process.env.CLOUDFLARE_DEPLOY_WEBHOOK, { method: "POST" }).catch(console.error);
      }
    } catch (err) {
      console.error("Problems rebuild check error:", err.message || err);
    }
  });

  // 2. ATTENDANCE CHECKER (Runs every 30 minutes)
  cron.schedule('*/30 * * * *', () => {
    checkAttendanceAndUnlockStep2(app);
  });

  // SMART FEED: fingerprints for posts that don't have one yet (only when SMART_FEED_ENABLED=true)
  cron.schedule('*/10 * * * *', () => {
    indexMissingPosts().catch((err) => console.error("Feed index job error:", err.message));
  });

  // 3. POST PUBLISHER (Runs every 1 minute)
  // Posts with several images can take more than a minute to upload. A run is skipped while
  // the previous one is still going, so a post is never sent to LinkedIn/Facebook twice.
  let postPublisherRunning = false;
  cron.schedule('* * * * *', async () => {
    if (postPublisherRunning) return;
    postPublisherRunning = true;
    try {
      const now = new Date();
      const duePosts = await Post.find({
        $or: [
          { status: "scheduled", scheduledFor: { $lte: now } },
          { "distribution.linkedin.status": "scheduled", "distribution.linkedin.scheduledFor": { $lte: now } },
          { "distribution.facebook.status": "scheduled", "distribution.facebook.scheduledFor": { $lte: now } }
        ]
      });

      for (const post of duePosts) {
        let modified = false;
        const apiTasks = []; // Holds all external API calls for this post

        // --- A. HANDLE LINKEDIN PUBLISHING ---
        if (post.distribution?.linkedin?.status === "scheduled" && new Date(post.distribution.linkedin.scheduledFor) <= now) {
          apiTasks.push(
            publishToLinkedIn(post)
              .then((urn) => {
                post.distribution.linkedin.status = "posted";
                post.distribution.linkedin.publishedAt = new Date();
                post.distribution.linkedin.postUrn = urn || null;
                post.distribution.linkedin.errorLog = null;
              })
              .catch((err) => {
                post.distribution.linkedin.status = "failed";
                post.distribution.linkedin.errorLog = err.message;
                return notifySocialFailure(app, post, "linkedin", err);
              })
          );
          modified = true;
        }

        // --- B. HANDLE FACEBOOK PUBLISHING ---
        if (post.distribution?.facebook?.status === "scheduled" && new Date(post.distribution.facebook.scheduledFor) <= now) {
          apiTasks.push(
            publishToFacebook(post)
              .then((result) => {
                post.distribution.facebook.status = "posted";
                post.distribution.facebook.publishedAt = new Date();
                post.distribution.facebook.postId = result?.postId || null;
                post.distribution.facebook.pageId = result?.pageId || null;
                post.distribution.facebook.errorLog = null;
              })
              .catch((err) => {
                post.distribution.facebook.status = "failed";
                post.distribution.facebook.errorLog = err.message;
                return notifySocialFailure(app, post, "facebook", err);
              })
          );
          modified = true;
        }

        // --- C. HANDLE CUTE FEED PUBLISHING ---
        if (post.status === "scheduled" && post.scheduledFor && new Date(post.scheduledFor) <= now) {
          post.status = "published";
          if (post.distribution?.cute) post.distribution.cute.status = "posted";
          post.createdAt = now; 
          modified = true;

          const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
          if (cloudflareWebhookUrl) {
            fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
          }
        }

        // Wait for all external APIs to process for this post concurrently
        if (apiTasks.length > 0) {
          await Promise.allSettled(apiTasks);
        }

        if (modified) {
          await post.save();
          console.log(`✅ Processed auto-publishing for scheduled post: ${post._id}`);
        }
      }

      // --- D. HANDLE BLOG PUBLISHING ---
      const dueBlogs = await Blog.find({ 
        status: "scheduled", 
        scheduledFor: { $lte: now, $ne: null } 
      });


      let triggeredBlogWebhook = false;

      for (const blog of dueBlogs) {
        blog.status = "published";
        blog.publishedAt = now; // Update the date so it shows today's date on the website!
        await blog.save();
        triggeredBlogWebhook = true;
        console.log(`✅ Auto-published scheduled blog: ${blog._id}`);
      }

      // If at least one blog was published, trigger the Cloudflare build ONCE
      if (triggeredBlogWebhook) {
        const cloudflareWebhookUrl = process.env.CLOUDFLARE_DEPLOY_WEBHOOK;
        if (cloudflareWebhookUrl) {
          fetch(cloudflareWebhookUrl, { method: "POST" }).catch(console.error);
          console.log("🚀 Pinged Cloudflare Webhook for new scheduled blogs");
        }
      }

    } catch (error) {
      console.error("Scheduled Post Cron Error:", error);
    } finally {
      postPublisherRunning = false;
    }
  });
};

module.exports = startAllCronJobs;