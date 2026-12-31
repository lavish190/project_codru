const { formatDateIn, formatTimeIn } = require("./timezone");

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const whenText = (date, timeZone) => `${formatDateIn(date, timeZone)}, ${formatTimeIn(date, timeZone)}`;

// Our own "call booked" email; Google sends the calendar invite separately.
// Leave meetLink empty while Google hasn't made one: the button then opens the booking page.
const discoveryCallTemplate = ({ name, date, timeZone, minutes, counselorName, meetLink }) => {
  const LOGO_URL = "https://res.cloudinary.com/da6jhcsmm/image/upload/v1772999280/logo_no_bg1_mfmk8x.png";
  const BOOKING_URL = `${(process.env.FRONTEND_URL || "https://app.curiousteamlearning.com").replace(/\/$/, "")}/homeschool-application`;
  const row = (label, value) => value ? `
            <tr>
              <td style="padding: 8px 16px 8px 0; color: #94a3b8; font-size: 14px; white-space: nowrap; vertical-align: top;">${label}</td>
              <td style="padding: 8px 0; color: #1e293b; font-size: 14px; font-weight: bold;">${escapeHtml(value)}</td>
            </tr>` : "";

  return `
    <div style="font-family: 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 600px; margin: 20px auto; border-radius: 24px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.1); border: 1px solid #f1f5f9;">

      <div style="background-color: #1765a4; padding: 40px 20px; text-align: center;">
        <img src="${LOGO_URL}" alt="Curious Team Learning" width="120" style="display: block; margin: 0 auto; width: 120px; height: auto;" />
      </div>

      <div style="padding: 40px 32px; background-color: #ffffff; text-align: center;">
        <h1 style="color: #1e293b; font-size: 24px; margin: 0 0 12px; font-weight: 800;">Your call is booked</h1>
        <p style="color: #64748b; font-size: 16px; line-height: 1.6; margin: 0 0 24px;">
          Hi <strong>${escapeHtml(name)}</strong>, we look forward to meeting you.
        </p>

        <div style="background-color: #f7f4f1; border-radius: 16px; padding: 12px 24px; text-align: left; margin-bottom: 28px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">${row("When", whenText(date, timeZone))}${row("Length", `${minutes} minutes`)}${row("With", counselorName)}${row("Where", "Google Meet")}
          </table>
        </div>

        <a href="${escapeHtml(meetLink || BOOKING_URL)}" style="display: inline-block; background-color: #ed7f23; color: #ffffff; padding: 16px 32px; text-decoration: none; border-radius: 12px; font-weight: bold; font-size: 16px;">
          ${meetLink ? "Join the call" : "See your booking"}
        </a>
        <p style="color: #64748b; font-size: 14px; line-height: 1.6; margin: 16px 0 0;">
          ${meetLink
            ? `Meeting link: <a href="${escapeHtml(meetLink)}" style="color: #1765a4;">${escapeHtml(meetLink.replace(/^https?:\/\//, ""))}</a>`
            : "Your meeting link is on its way in a calendar invite. You can also join from your booking page."}
        </p>
      </div>

      <div style="background-color: #f1f5f9; padding: 30px; text-align: center;">
        <p style="color: #1765a4; font-size: 14px; font-weight: bold; margin: 0 0 5px 0;">Need another time? Reply to this email.</p>
        <p style="color: #94a3b8; font-size: 12px; margin: 0;">
          &copy; ${new Date().getFullYear()} Curious Team Learning
        </p>
      </div>
    </div>
  `;
};

const discoveryCallSubject = (date, timeZone) => `Your call with CuTe Learning: ${whenText(date, timeZone)}`;

module.exports = { discoveryCallTemplate, discoveryCallSubject };
