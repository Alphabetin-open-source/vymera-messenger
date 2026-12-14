const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { authenticate, generateToken } = require('../../../shared/middleware/auth');
const { formatUser } = require('../../../shared/lib/helpers');
const pool = require('../../../shared/db/connection');

const router = express.Router();

// In-memory pairing sessions: id -> { secret, status, token, user, e2ee, expiresAt }
const sessions = new Map();
// One-shot E2EE handoff so an already-linked web client can unlock messages
// without a full re-pair (phone pushes keys while web is open).
const e2eeHandoff = new Map(); // userId -> { publicKey, secretKey, expiresAt }
const SESSION_TTL_MS = 3 * 60 * 1000; // QR valid for 3 minutes, like WhatsApp Web
const HANDOFF_TTL_MS = 5 * 60 * 1000;

let e2eeColumnReady = false;
const ensureDeviceE2eeColumn = async () => {
  if (e2eeColumnReady) return;
  try {
    await pool.execute('ALTER TABLE devices ADD COLUMN e2eeBundle TEXT');
  } catch (e) {
    // column already exists
  }
  e2eeColumnReady = true;
};

const acceptE2eeKeys = (body) => {
  const pk = String(body?.e2eePublicKey || body?.publicKey || '').trim();
  const sk = String(body?.e2eeSecretKey || body?.secretKey || '').trim();
  // tweetnacl base64 keys are ~44 chars; allow headroom for padding/variants
  if (!pk || !sk || pk.length > 512 || sk.length > 512) return null;
  if (pk.length < 20 || sk.length < 20) return null;
  return { publicKey: pk, secretKey: sk };
};

const stashHandoff = (userId, keys) => {
  if (!userId || !keys) return;
  e2eeHandoff.set(String(userId), {
    publicKey: keys.publicKey,
    secretKey: keys.secretKey,
    expiresAt: Date.now() + HANDOFF_TTL_MS,
  });
};

const persistDeviceKeys = async (userId, deviceId, keys) => {
  if (!userId || !deviceId || !keys) return;
  await ensureDeviceE2eeColumn();
  try {
    await pool.execute(
      'UPDATE devices SET e2eeBundle = ? WHERE userId = ? AND deviceId = ?',
      [JSON.stringify(keys), userId, deviceId]
    );
  } catch (e) {
    console.warn('persistDeviceKeys', e.message);
  }
};

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (s.expiresAt < now) sessions.delete(id);
  }
  for (const [uid, h] of e2eeHandoff) {
    if (h.expiresAt < now) e2eeHandoff.delete(uid);
  }
}, 30 * 1000).unref();

const getSession = (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s || s.expiresAt < Date.now()) {
    res.status(404).json({ success: false, message: 'QR code expired. Please refresh on the desktop app.' });
    return null;
  }
  return s;
};

// Browser client has no Electron IPC, so it loads the QR as a PNG.
router.get('/qr.png', async (req, res) => {
  const text = String(req.query.text || '');
  if (!text.startsWith('vymera://pair?') || text.length > 400) {
    return res.status(400).json({ success: false, message: 'Invalid QR text' });
  }
  try {
    const png = await QRCode.toBuffer(text, { width: 320, margin: 1 });
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'no-store');
    res.send(png);
  } catch (e) {
    res.status(500).json({ success: false, message: 'Could not render QR' });
  }
});

// Desktop app calls this and renders the returned payload as a QR code.
router.post('/session', (req, res) => {
  const id = crypto.randomUUID();
  const secret = crypto.randomBytes(24).toString('hex');
  sessions.set(id, { secret, status: 'pending', expiresAt: Date.now() + SESSION_TTL_MS });
  res.json({
    success: true,
    sessionId: id,
    secret,
    qrPayload: `vymera://pair?id=${id}&key=${secret}`,
    expiresIn: SESSION_TTL_MS / 1000,
  });
});

// Desktop polls this until the phone approves (or the session expires).
// The secret is required so a guessed session id can't leak a token.
router.get('/session/:id', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s || s.expiresAt < Date.now()) {
    return res.status(404).json({ success: false, message: 'Session expired' });
  }
  if (s.secret !== req.query.secret) {
    return res.status(403).json({ success: false, message: 'Invalid session key' });
  }
  if (s.status === 'approved') {
    const payload = {
      success: true,
      status: 'approved',
      token: s.token,
      user: s.user,
      e2ee: s.e2ee || null,
      deviceId: s.deviceId || null,
    };
    sessions.delete(req.params.id); // token + keys handed out exactly once
    return res.json(payload);
  }
  res.json({ success: true, status: s.status });
});

// Phone (logged in) approves a scanned QR — issues a JWT for the desktop.
router.post('/session/:id/approve', authenticate, async (req, res) => {
  const s = getSession(req, res);
  if (!s) return;
  if (s.secret !== req.body.secret) {
    return res.status(403).json({ success: false, message: 'Invalid QR code' });
  }
  const deviceId = `web-${crypto.randomBytes(4).toString('hex')}`;
  try {
    await ensureDeviceE2eeColumn();
    await pool.execute(
      'INSERT INTO devices (id, deviceId, deviceName, platform, deviceModel, osVersion, appVersion, pushToken, lastActive, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)',
      [crypto.randomUUID(), deviceId, 'Chrome on computer', 'web', 'Browser', '', 'web', null, req.user.id]
    );
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Could not save this linked device' });
  }

  // Phone shares its E2EE keypair so web can decrypt the same chats (WhatsApp-like).
  const keys = acceptE2eeKeys(req.body);
  if (keys) {
    s.e2ee = keys;
    stashHandoff(req.user.id, keys);
    await persistDeviceKeys(req.user.id, deviceId, keys);
  } else {
    console.warn('[pairing] approve without E2EE keys — web will stay locked until handoff');
  }

  s.deviceId = deviceId;
  s.status = 'approved';
  s.token = generateToken(req.user.id, {
    epoch: req.auth?.epoch,
    deviceId,
  });
  s.user = formatUser(req.user);
  res.json({
    success: true,
    message: 'Desktop device linked successfully',
    e2eeAccepted: !!keys,
    deviceId,
  });
});

/** Phone pushes E2EE keys for an already-linked web session (one-shot). */
router.post('/e2ee-handoff', authenticate, async (req, res) => {
  const keys = acceptE2eeKeys(req.body);
  if (!keys) {
    return res.status(400).json({ success: false, message: 'E2EE keys required' });
  }
  stashHandoff(req.user.id, keys);
  // Also refresh every web device for this user so a linked laptop can pull keys later.
  try {
    await ensureDeviceE2eeColumn();
    await pool.execute(
      `UPDATE devices SET e2eeBundle = ? WHERE userId = ? AND (platform = 'web' OR deviceId LIKE 'web-%')`,
      [JSON.stringify(keys), req.user.id]
    );
  } catch (e) {}
  res.json({ success: true, message: 'Keys ready for web. Keep Vymera Web open.' });
});

/** Web client pulls handoff keys once (authenticated JWT). */
router.get('/e2ee-handoff', authenticate, (req, res) => {
  const uid = String(req.user.id);
  const h = e2eeHandoff.get(uid);
  if (!h || h.expiresAt < Date.now()) {
    e2eeHandoff.delete(uid);
    return res.json({ success: true, e2ee: null });
  }
  // Keep available for a short window so multiple polls / tabs can succeed.
  // Consume after first successful read by setting a short remaining TTL.
  h.expiresAt = Math.min(h.expiresAt, Date.now() + 15000);
  res.json({ success: true, e2ee: { publicKey: h.publicKey, secretKey: h.secretKey } });
});

/**
 * Linked web device loads its stored phone keypair (WhatsApp-like:
 * once linked, refresh should still unlock without scanning again).
 */
router.get('/device-keys', authenticate, async (req, res) => {
  try {
    await ensureDeviceE2eeColumn();
    const deviceId = req.auth?.deviceId;
    if (!deviceId) {
      return res.json({ success: true, e2ee: null });
    }
    const [rows] = await pool.execute(
      'SELECT e2eeBundle FROM devices WHERE userId = ? AND deviceId = ? LIMIT 1',
      [req.user.id, deviceId]
    );
    const raw = rows[0]?.e2eeBundle;
    if (!raw) {
      // Fallback: any web device bundle for this user (handoff may have refreshed all).
      const [any] = await pool.execute(
        `SELECT e2eeBundle FROM devices WHERE userId = ? AND e2eeBundle IS NOT NULL
         AND (platform = 'web' OR deviceId LIKE 'web-%') ORDER BY lastActive DESC LIMIT 1`,
        [req.user.id]
      );
      if (!any[0]?.e2eeBundle) return res.json({ success: true, e2ee: null });
      try {
        const parsed = JSON.parse(any[0].e2eeBundle);
        if (parsed?.publicKey && parsed?.secretKey) {
          return res.json({ success: true, e2ee: parsed });
        }
      } catch (e) {}
      return res.json({ success: true, e2ee: null });
    }
    const parsed = JSON.parse(raw);
    if (!parsed?.publicKey || !parsed?.secretKey) {
      return res.json({ success: true, e2ee: null });
    }
    res.json({ success: true, e2ee: parsed });
  } catch (e) {
    console.error('device-keys', e);
    res.status(500).json({ success: false, message: 'Could not load keys' });
  }
});

// Phone rejects a scanned QR.
router.post('/session/:id/reject', authenticate, (req, res) => {
  const s = getSession(req, res);
  if (!s) return;
  if (s.secret !== req.body.secret) {
    return res.status(403).json({ success: false, message: 'Invalid QR code' });
  }
  sessions.delete(req.params.id);
  res.json({ success: true, message: 'Link request rejected' });
});

module.exports = router;
