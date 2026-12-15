const express = require('express');
const router = express.Router();
const pool = require('../../../shared/db/connection');
const { authenticate } = require('../../../shared/middleware/auth');

let tableReady = null;
const ensureTable = () => {
  if (!tableReady) {
    tableReady = pool.execute(
      `CREATE TABLE IF NOT EXISTS web_push_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(userId, endpoint)
      )`
    ).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
};

// Public VAPID key — safe to expose (it only identifies the sender).
router.get('/vapid-key', (req, res) => {
  res.json({ success: true, publicKey: process.env.VAPID_PUBLIC_KEY || '' });
});

router.post('/subscribe', authenticate, async (req, res) => {
  try {
    const sub = req.body?.subscription || req.body || {};
    const endpoint = String(sub.endpoint || '');
    const p256dh = String(sub.keys?.p256dh || '');
    const auth = String(sub.keys?.auth || '');
    if (!endpoint || !p256dh || !auth) {
      return res.status(400).json({ success: false, message: 'Invalid subscription' });
    }
    await ensureTable();
    await pool.execute(
      `INSERT INTO web_push_subscriptions (userId, endpoint, p256dh, auth)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(userId, endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
      [req.user.id, endpoint, p256dh, auth]
    );
    res.json({ success: true });
  } catch (e) {
    console.error('push subscribe error:', e.message);
    res.status(500).json({ success: false, message: 'Could not save subscription' });
  }
});

router.post('/unsubscribe', authenticate, async (req, res) => {
  try {
    const endpoint = String(req.body?.endpoint || req.body?.subscription?.endpoint || '');
    if (endpoint) {
      await ensureTable();
      await pool.execute(
        'DELETE FROM web_push_subscriptions WHERE userId = ? AND endpoint = ?',
        [req.user.id, endpoint]
      );
    }
    res.json({ success: true });
  } catch (e) {
    console.error('push unsubscribe error:', e.message);
    res.status(500).json({ success: false, message: 'Could not remove subscription' });
  }
});

module.exports = router;
