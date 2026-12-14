const { v4: uuidv4 } = require('uuid');
const pool = require('../../../shared/db/connection');
const { sendMail } = require('./mailService');

const ACK = (ref) =>
  `Hello,

Thank you for contacting Vymera Support.

Your request ${ref} has been received, and a confirmation has been sent to your email. We will look into this and work to resolve it within 48 hours. If we need a screenshot or any other detail, we will reply on this same ticket.

You can follow the ticket inside the Vymera app under Profile → Support.

— Vymera Support
support@vymera.app`;

let ready;

const ensureTables = async () => {
  if (ready) return;
  await pool.execute(`CREATE TABLE IF NOT EXISTS support_tickets (
    id TEXT PRIMARY KEY,
    ref TEXT,
    userId TEXT,
    source TEXT,
    contactName TEXT,
    contactEmail TEXT,
    subject TEXT,
    status TEXT,
    externalId TEXT,
    createdAt TEXT,
    updatedAt TEXT,
    closedAt TEXT
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS support_messages (
    id TEXT PRIMARY KEY,
    ticketId TEXT,
    senderType TEXT,
    senderName TEXT,
    body TEXT,
    attachmentUrl TEXT,
    externalId TEXT,
    createdAt TEXT
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS admin_password_resets (
    token TEXT PRIMARY KEY,
    userId TEXT,
    expiresAt INTEGER
  )`);
  ready = true;
};

const addMessage = async (ticketId, { senderType, senderName, body, attachmentUrl, externalId }) => {
  const id = uuidv4();
  await pool.execute(
    `INSERT INTO support_messages (id, ticketId, senderType, senderName, body, attachmentUrl, externalId, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
    [id, ticketId, senderType, senderName || '', body || '', attachmentUrl || null, externalId || null]
  );
  await pool.execute(`UPDATE support_tickets SET updatedAt = datetime('now') WHERE id = ?`, [ticketId]);
  return id;
};

const createTicket = async ({
  userId, source, contactName, contactEmail, subject, body, attachmentUrl, externalId,
}) => {
  await ensureTables();
  if (externalId) {
    const [dup] = await pool.execute('SELECT id FROM support_tickets WHERE externalId = ?', [externalId]);
    if (dup[0]) return null;
  }
  const id = uuidv4();
  const ref = `VY-${id.slice(0, 6).toUpperCase()}`;
  await pool.execute(
    `INSERT INTO support_tickets
      (id, ref, userId, source, contactName, contactEmail, subject, status, externalId, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, datetime('now'), datetime('now'))`,
    [id, ref, userId || null, source || 'app', contactName || '', contactEmail || '', subject || 'Support request', externalId || null]
  );
  if (body || attachmentUrl) {
    await addMessage(id, {
      senderType: 'user',
      senderName: contactName || contactEmail || 'Customer',
      body,
      attachmentUrl,
      externalId,
    });
  }
  await addMessage(id, {
    senderType: 'system',
    senderName: 'Vymera Support',
    body: ACK(ref),
  });
  if (contactEmail) {
    sendMail({
      to: contactEmail,
      subject: `We received your request ${ref}`,
      text: ACK(ref),
      replyTo: 'support@vymera.app',
    }).catch((e) => console.warn('Support ack email failed:', e.message));
  }
  return { id, ref };
};

const listTickets = async ({ userId, source, status } = {}) => {
  await ensureTables();
  let sql = 'SELECT * FROM support_tickets WHERE 1=1';
  const params = [];
  if (userId) { sql += ' AND userId = ?'; params.push(userId); }
  if (source) { sql += ' AND source = ?'; params.push(source); }
  if (status) { sql += ' AND status = ?'; params.push(status); }
  sql += ' ORDER BY updatedAt DESC LIMIT 200';
  const [rows] = await pool.execute(sql, params);
  return rows;
};

const getTicket = async (id, userId) => {
  await ensureTables();
  const [tickets] = await pool.execute('SELECT * FROM support_tickets WHERE id = ?', [id]);
  const ticket = tickets[0];
  if (!ticket) return null;
  if (userId && ticket.userId !== userId) return null;
  const [messages] = await pool.execute(
    'SELECT * FROM support_messages WHERE ticketId = ? ORDER BY createdAt ASC',
    [id]
  );
  return { ticket, messages };
};

const replyTicket = async (id, { body, close }) => {
  await ensureTables();
  const [tickets] = await pool.execute('SELECT * FROM support_tickets WHERE id = ?', [id]);
  const ticket = tickets[0];
  if (!ticket) return null;
  if (ticket.status === 'closed' && !close) {
    await pool.execute(`UPDATE support_tickets SET status = 'open', closedAt = NULL WHERE id = ?`, [id]);
  }
  await addMessage(id, { senderType: 'admin', senderName: 'Vymera Support', body });
  if (close) {
    await pool.execute(
      `UPDATE support_tickets SET status = 'closed', closedAt = datetime('now'), updatedAt = datetime('now') WHERE id = ?`,
      [id]
    );
  }
  if (ticket.contactEmail && body) {
    const statusLine = close ? '\n\nThis ticket is now closed. Reply to this email if you still need help.\n' : '';
    sendMail({
      to: ticket.contactEmail,
      subject: `Re: ${ticket.subject} [${ticket.ref}]`,
      text: `${body}${statusLine}\n— Vymera Support\nsupport@vymera.app`,
      replyTo: 'support@vymera.app',
    }).catch((e) => console.warn('Support reply email failed:', e.message));
  }
  return getTicket(id);
};

module.exports = { ensureTables, createTicket, listTickets, getTicket, replyTicket, addMessage };
