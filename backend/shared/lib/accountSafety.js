const crypto = require('crypto');
const pool = require('../db/connection');
const { parseJson } = require('./helpers');

const TERMS_VERSION = '2026-12-01';

const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

let schemaReady = null;

const ensureComplianceSchema = () => {
  if (!schemaReady) {
    schemaReady = (async () => {
      const statements = [
        `CREATE TABLE IF NOT EXISTS user_reports (
          id TEXT PRIMARY KEY,
          reporterId TEXT NOT NULL,
          reportedId TEXT NOT NULL,
          reason TEXT NOT NULL,
          description TEXT,
          status TEXT DEFAULT 'pending',
          action TEXT,
          notes TEXT,
          messageId TEXT,
          reportType TEXT,
          reviewedAt DATETIME,
          createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
        )`,
        'ALTER TABLE users ADD COLUMN termsAcceptedAt DATETIME',
        'ALTER TABLE users ADD COLUMN termsVersion TEXT',
        'ALTER TABLE users ADD COLUMN deletedAt DATETIME',
        'ALTER TABLE user_reports ADD COLUMN messageId TEXT',
        'ALTER TABLE user_reports ADD COLUMN reportType TEXT',
      ];
      for (const sql of statements) {
        try {
          await pool.execute(sql);
        } catch (e) {
          const msg = String(e.message || '');
          if (!/duplicate column|already exists/i.test(msg)) {
            console.warn('Compliance schema:', msg);
          }
        }
      }
    })();
  }
  return schemaReady;
};

const eitherBlocked = async (userA, userB) => {
  if (!userA || !userB || userA === userB) return false;
  const [rows] = await pool.execute(
    'SELECT id, blockedUsers FROM users WHERE id = ? OR id = ?',
    [userA, userB]
  );
  return rows.some((row) => {
    const list = parseJson(row.blockedUsers, []);
    const other = row.id === userA ? userB : userA;
    return Array.isArray(list) && list.includes(other);
  });
};

const purgePersonalData = async (userId) => {
  await ensureComplianceSchema();
  const stamp = `deleted${Date.now()}`;
  await pool.execute(
    `UPDATE messages SET content = '', mediaUrl = NULL, mediaMetadata = NULL
     WHERE senderId = ?`,
    [userId]
  );
  try {
    await pool.execute('DELETE FROM devices WHERE userId = ?', [userId]);
    await pool.execute('DELETE FROM user_backups WHERE userId = ?', [userId]);
  } catch (e) {
    console.warn('Device cleanup:', e.message);
  }
  await pool.execute(
    `UPDATE users
     SET fullName = ?, username = ?, mobileNumber = ?, email = ?,
         profilePicture = NULL, bio = NULL, statusMessage = NULL,
         otpCode = NULL, otpExpiresAt = NULL, securityPin = NULL,
         password = NULL, googleId = NULL, appleId = NULL,
         isSuspended = 1, isOnline = 0, deletedAt = NOW()
     WHERE id = ?`,
    ['Deleted user', stamp, stamp, `${stamp}@deleted.vymera`, userId]
  );
};

const recordTermsAcceptance = async (userId) => {
  await ensureComplianceSchema();
  try {
    await pool.execute(
      'UPDATE users SET termsAcceptedAt = NOW(), termsVersion = ? WHERE id = ?',
      [TERMS_VERSION, userId]
    );
  } catch (e) {
    console.warn('Terms acceptance:', e.message);
  }
};

const receiptsEnabled = async (userId) => {
  try {
    const [rows] = await pool.execute('SELECT readReceipts FROM users WHERE id = ?', [userId]);
    const value = rows[0]?.readReceipts;
    if (value === 0 || value === false || value === '0') return false;
    return true;
  } catch (e) {
    return true;
  }
};

module.exports = {
  TERMS_VERSION,
  hashOtp,
  ensureComplianceSchema,
  eitherBlocked,
  purgePersonalData,
  recordTermsAcceptance,
  receiptsEnabled,
};
