const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const LOGO_URL = "https://res.cloudinary.com/da6jhcsmm/image/upload/v1772999280/logo_no_bg1_mfmk8x.png";

const row = (label, value) => value ? `
            <tr>
              <td style="padding: 8px 16px 8px 0; color: #64748b; font-size: 14px; vertical-align: top; width: 45%;">${escapeHtml(label)}</td>
              <td style="padding: 8px 0; color: #1e293b; font-size: 14px; font-weight: bold; vertical-align: top;">${escapeHtml(value)}</td>
            </tr>` : "";

const button = (href, color, text) =>
  `<a href="${escapeHtml(href)}" style="background-color: ${color}; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 12px; font-weight: bold; font-size: 14px; display: inline-block; margin: 0 8px 8px 0;">${text}</a>`;

const leadSection = (lead) => {
  const when = new Date(lead.submittedAt).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
  });
  return `
        <div style="background-color: #f7f4f1; border-radius: 16px; padding: 20px 24px; margin-bottom: 20px;">
          <h2 style="color: #1e293b; font-size: 18px; margin: 0 0 8px;">${escapeHtml(lead.name || "Name not given")}</h2>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${row("Phone", lead.phone && `+${lead.phone}`)}${row("Email", lead.email)}${row("Sent", `${when} (India time)`)}${lead.answers.map((a) => row(a.question, a.answer)).join("")}${row("Ad", lead.adName || lead.campaignName)}${row("Form", lead.formName)}
          </table>
          ${lead.phone ? `<div style="margin-top: 16px;">${button(`tel:+${lead.phone}`, "#1765a4", "Call")}${button(`https://wa.me/${lead.phone}`, "#128c4a", "WhatsApp")}</div>` : ""}
        </div>`;
};

// Team email for new Facebook / Instagram ad leads (one or several)
const metaLeadTemplate = (leads) => {
  const crmUrl = `${(process.env.FRONTEND_URL || "https://app.curiousteamlearning.com").replace(/\/$/, "")}/crm`;
  return `
    <div style="font-family: 'Segoe UI', Helvetica, Arial, sans-serif; max-width: 600px; margin: 20px auto; border-radius: 24px; overflow: hidden; border: 1px solid #f1f5f9;">
      <div style="background-color: #1765a4; padding: 32px 20px; text-align: center;">
        <img src="${LOGO_URL}" alt="Curious Team Learning" width="100" style="display: block; margin: 0 auto 12px;" />
        <h1 style="color: #ffffff; margin: 0; font-size: 20px;">${leads.length === 1 ? "New lead from your ad" : `${leads.length} new leads from your ads`}</h1>
      </div>
      <div style="padding: 32px 24px; background-color: #ffffff;">${leads.map(leadSection).join("")}
        <div style="text-align: center;">${button(crmUrl, "#c2600f", "Open the CRM")}</div>
      </div>
    </div>`;
};

module.exports = { metaLeadTemplate };
