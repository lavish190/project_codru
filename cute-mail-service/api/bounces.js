const { ImapFlow } = require("imapflow");

// Who we couldn't deliver to lately. When an address doesn't exist, Gmail puts a "Delivery
// Status Notification (Failure)" in our inbox, usually within a second or two. This reads
// those notices only (same mailbox and password as api/send.js) and changes nothing.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  if (req.headers.authorization !== `Bearer ${process.env.MICROSERVICE_SECRET}`) {
    return res.status(401).json({ error: "Unauthorized. Invalid API Key." });
  }

  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: process.env.EMAIL, pass: process.env.PASSWORD },
    logger: false,
    connectionTimeout: 6000,
    greetingTimeout: 4000,
    socketTimeout: 6000
  });
  client.on("error", () => {}); // a dropped connection also rejects the call below

  try {
    await client.connect();
    await client.mailboxOpen("INBOX", { readOnly: true });
    // IMAP dates have no time, so ask for two days and keep the newest notices
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const found = (await client.search({ from: "mailer-daemon", since }, { uid: true })) || [];

    const bounces = [];
    if (found.length) {
      const latest = found.slice(-20).join(",");
      for await (const mail of client.fetch(latest, { envelope: true, internalDate: true, headers: ["x-failed-recipients"] }, { uid: true })) {
        if (/delay/i.test(mail.envelope?.subject || "")) continue; // Gmail is still trying
        const list = String(mail.headers || "").replace(/\r?\n[ \t]+/g, " ").match(/^x-failed-recipients:(.*)$/im);
        for (const email of (list ? list[1] : "").split(",")) {
          if (email.trim()) bounces.push({ email: email.trim().toLowerCase(), at: new Date(mail.internalDate).toISOString() });
        }
      }
    }
    await client.logout();
    res.status(200).json({ bounces });
  } catch (error) {
    client.close();
    console.error("Bounce check error:", error.responseText || error.message);
    res.status(500).json({ error: "Failed to check the mailbox." });
  }
}
