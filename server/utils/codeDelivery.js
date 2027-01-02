// Tells someone who waits for a code that their email address doesn't work. Gmail accepts
// every mail from us first and sends a failure notice to our inbox right after; the mail
// service reads those notices (cute-mail-service/api/bounces.js).
const axios = require("axios");
const OTP = require("../models/otpSchema");

const FRESH_MS = 4000; // one look at the mailbox serves everyone who asks in this time
const CLOCK_SLACK_MS = 60 * 1000;

let look = { at: 0, bounces: null };

const recentBounces = () => {
  if (!look.bounces || Date.now() - look.at > FRESH_MS) {
    look = {
      at: Date.now(),
      bounces: axios
        .post("https://mail.curiousteamlearning.com/api/bounces", {}, {
          headers: { Authorization: `Bearer ${process.env.MICROSERVICE_SECRET}` },
          timeout: 12000,
        })
        .then((r) => (Array.isArray(r.data?.bounces) ? r.data.bounces : []))
        .catch((error) => {
          console.error("Bounce check failed:", error.message);
          return [];
        }),
    };
  }
  return look.bounces;
};

/** True when the code last sent to this email came back. Only answers while a code is waiting. */
const codeCameBack = async (email) => {
  const record = await OTP.findOne({ $or: [{ email }, { sentTo: email }] }).sort({ createdAt: -1 });
  if (!record) return false;
  if (record.undelivered) return true;

  const sentAfter = record.createdAt.getTime() - CLOCK_SLACK_MS;
  const bounced = (await recentBounces()).some((b) => b.email === email && new Date(b.at).getTime() >= sentAfter);
  if (bounced) await OTP.updateOne({ _id: record._id }, { undelivered: true });
  return bounced;
};

module.exports = { codeCameBack };
