const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { createTicket } = require('./supportService');

const boxes = () => [
  { user: process.env.INFO_EMAIL, pass: process.env.INFO_EMAIL_PASS, source: 'info' },
  { user: process.env.SUPPORT_EMAIL, pass: process.env.SUPPORT_EMAIL_PASS, source: 'support' },
].filter((b) => b.user && b.pass);

const ownAddresses = () => new Set(
  [process.env.INFO_EMAIL, process.env.SUPPORT_EMAIL, process.env.SMTP_USER]
    .filter(Boolean)
    .map((a) => a.toLowerCase())
);

const pullBox = async (box) => {
  const client = new ImapFlow({
    host: process.env.IMAP_HOST || '127.0.0.1',
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    auth: { user: box.user, pass: box.pass },
    tls: { rejectUnauthorized: false },
    logger: false,
  });
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    const uids = await client.search({ seen: false });
    for (const uid of uids) {
      const msg = await client.fetchOne(uid, { source: true, envelope: true }, { uid: true });
      if (!msg?.source) continue;
      const parsed = await simpleParser(msg.source);
      const from = parsed.from?.value?.[0] || {};
      const fromAddr = (from.address || '').toLowerCase();
      const externalId = parsed.messageId || `${box.user}:${uid}`;
      if (!ownAddresses().has(fromAddr)) {
        const subject = parsed.subject || 'Email';
        const text = (parsed.text || '').trim().slice(0, 8000) || '(no text)';
        await createTicket({
          source: box.source,
          contactName: from.name || fromAddr,
          contactEmail: fromAddr,
          subject,
          body: text,
          externalId,
        });
      }
      await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
};

const syncSupportMail = async () => {
  for (const box of boxes()) {
    try {
      await pullBox(box);
    } catch (e) {
      console.warn(`Mail sync ${box.user} failed:`, e.message);
    }
  }
};

const startSupportMailSync = () => {
  if (!boxes().length) return;
  const run = () => syncSupportMail().catch((e) => console.warn('Mail sync failed:', e.message));
  setTimeout(run, 8000);
  setInterval(run, 60 * 1000);
};

module.exports = { startSupportMailSync };
