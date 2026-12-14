const nodemailer = require('nodemailer');

let transport;

const isConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

const getTransport = () => {
  if (!isConfigured()) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_PORT) === '465',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
      tls: { rejectUnauthorized: false },
    });
  }
  return transport;
};

const sendMail = async ({ to, subject, text, from, replyTo }) => {
  const tx = getTransport();
  if (!tx || !to) return { sent: false };
  await tx.sendMail({
    from: from || process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    replyTo: replyTo || undefined,
  });
  return { sent: true };
};

module.exports = { sendMail, isConfigured };
