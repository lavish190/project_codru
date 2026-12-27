const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// "New sign-in" email, in the same look as the password email
const signInAlertTemplate = ({ name, username, device, when, method, notMeLink }) => {
  const LOGO_URL = "https://res.cloudinary.com/da6jhcsmm/image/upload/v1772999280/logo_no_bg1_mfmk8x.png";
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

      <div style="padding: 40px; background-color: #ffffff; text-align: center;">
        <h1 style="color: #1e293b; font-size: 24px; margin: 0 0 12px; font-weight: 800;">New sign-in</h1>
        <p style="color: #64748b; font-size: 16px; line-height: 1.6; margin: 0 0 24px;">
          Hi <strong>${escapeHtml(name)}</strong>, your account was just signed in to.
        </p>

        <div style="background-color: #f7f4f1; border-radius: 16px; padding: 12px 24px; text-align: left; margin-bottom: 28px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">${row("Account", `@${username}`)}${row("Device", device)}${row("When", when)}${row("Signed in with", method)}
          </table>
        </div>

        <p style="color: #64748b; font-size: 16px; line-height: 1.6; margin: 0 0 24px;">
          Was it you? Then there is nothing to do.
        </p>

        <a href="${notMeLink}" style="display: inline-block; background-color: #ed7f23; color: #ffffff; padding: 16px 32px; text-decoration: none; border-radius: 12px; font-weight: bold; font-size: 16px;">
          This wasn't me
        </a>
        <p style="color: #94a3b8; font-size: 13px; line-height: 1.6; margin: 16px 0 0;">
          It signs that device out and helps you change your password.
        </p>
      </div>

      <div style="background-color: #f1f5f9; padding: 30px; text-align: center;">
        <p style="color: #1765a4; font-size: 14px; font-weight: bold; margin: 0 0 5px 0;">Curious Team Learning Security</p>
        <p style="color: #94a3b8; font-size: 12px; margin: 0;">
          You can see all your devices in the app, in Settings.<br>
          &copy; ${new Date().getFullYear()} Curious Team.
        </p>
      </div>
    </div>
  `;
};

module.exports = signInAlertTemplate;
