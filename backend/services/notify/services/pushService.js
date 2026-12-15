/**
 * High-priority push for closed / locked phones.
 * Expo Push (ExponentPushToken) + optional Firebase Admin (FCM tokens).
 */
const pool = require('../../../shared/db/connection');
const { parseJson } = require('../../../shared/lib/helpers');

let firebaseReady = false;
let firebaseMessaging = null;

const initFirebase = () => {
  if (firebaseReady) return firebaseMessaging;
  firebaseReady = true;
  try {
    const admin = require('firebase-admin');
    if (admin.apps.length) {
      firebaseMessaging = admin.messaging();
      return firebaseMessaging;
    }
    const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const path = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    let credential = null;
    if (json) {
      credential = admin.credential.cert(JSON.parse(json));
    } else if (path) {
      credential = admin.credential.cert(require(path));
    }
    if (!credential) {
      console.warn('Firebase Admin not configured (set FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_KEY)');
      return null;
    }
    admin.initializeApp({ credential });
    firebaseMessaging = admin.messaging();
    console.log('Firebase Admin messaging ready');
  } catch (e) {
    console.warn('Firebase Admin not configured:', e.message);
    firebaseMessaging = null;
  }
  return firebaseMessaging;
};

const collectTokens = async (userId) => {
  const [devices] = await pool.execute(
    'SELECT pushToken FROM devices WHERE userId = ? AND pushToken IS NOT NULL AND pushToken != "" AND (isActive = 1 OR isActive = true OR isActive = "true" OR isActive IS NULL)',
    [userId]
  );
  const expo = [];
  const fcm = [];
  const seen = new Set();
  const add = (raw) => {
    const t = String(raw || '').trim();
    if (!t || seen.has(t)) return;
    seen.add(t);
    if (t.startsWith('ExponentPushToken')) expo.push(t);
    else fcm.push(t);
  };
  for (const d of devices) add(d.pushToken);
  try {
    const [users] = await pool.execute('SELECT pushToken FROM users WHERE id = ?', [userId]);
    add(users[0]?.pushToken);
  } catch (e) {}
  return { expo, fcm };
};

const loadNotifPrefs = async (userId) => {
  try {
    const [rows] = await pool.execute('SELECT notifPrefs FROM users WHERE id = ?', [userId]);
    const prefs = parseJson(rows[0]?.notifPrefs, null);
    if (prefs && typeof prefs === 'object') {
      return {
        msg_preview: prefs.msg_preview === true,
        msg_hide_sender: prefs.msg_hide_sender === true,
      };
    }
  } catch (e) {}
  // Privacy-first defaults for lock-screen / closed-app pushes.
  return { msg_preview: false, msg_hide_sender: false };
};

const applyPrivacy = (payload, prefs) => {
  const isCall = payload?.channelId === 'vymera-calls'
    || payload?.channelId === 'vymera-sys-call-v1'
    || payload?.data?.type === 'incoming-call'
    || payload?.data?.type === 'missed-call';
  if (isCall) return payload;
  const title = prefs.msg_hide_sender ? 'Vymera' : (payload.title || 'Vymera');
  const body = prefs.msg_preview ? (payload.body || 'New message') : 'New message';
  return { ...payload, title, body };
};

const sendExpo = async (tokens, { title, body, data = {}, sound = 'default', channelId }) => {
  if (!tokens.length) return { sent: 0 };
  // Calls must not sit in the push network for an hour — that caused
  // phones to ring 10–15 minutes after the caller already hung up.
  const isCall = channelId === 'vymera-calls'
    || channelId === 'vymera-sys-call-v1'
    || data?.type === 'incoming-call'
    || data?.type === 'missed-call';
  // ~45s for calls: long enough for a quick Doze wake, short enough to
  // avoid ringing long after hang-up (client also age-checks createdAt).
  // High priority wakes a locked / screen-off phone immediately.
  // Calls still expire in 45s so a hung-up invite cannot ring later.
  const ttlSec = isCall ? 45 : 60 * 60;
  const messages = tokens.map((to) => ({
    to,
    title,
    body,
    data,
    sound: sound || null,
    priority: 'high',
    channelId: channelId || (isCall ? 'vymera-sys-call-v1' : 'vymera-sys-msg-v5'),
    ttl: ttlSec,
    expiration: Math.floor(Date.now() / 1000) + ttlSec,
    _contentAvailable: true,
  }));
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
        },
        body: JSON.stringify(chunk),
      });
      const text = await res.text();
      if (!res.ok) {
        console.warn('Expo push HTTP', res.status, text.slice(0, 300));
        continue;
      }
      try {
        const parsed = JSON.parse(text);
        const tickets = Array.isArray(parsed?.data) ? parsed.data : [parsed?.data].filter(Boolean);
        tickets.forEach((t) => {
          if (t?.status === 'ok') sent += 1;
          else console.warn('Expo ticket', t?.status, t?.message || t?.details?.error || JSON.stringify(t).slice(0, 160));
        });
      } catch (e) {
        console.warn('Expo push response', text.slice(0, 200));
      }
    } catch (e) {
      console.warn('Expo push failed:', e.message);
    }
  }
  return { sent };
};

const sendFcm = async (tokens, { title, body, data = {}, channelId }) => {
  const messaging = initFirebase();
  if (!messaging || !tokens.length) {
    if (tokens.length && !messaging) {
      console.warn('FCM tokens present but Firebase Admin is not configured');
    }
    return { sent: 0 };
  }
  const stringData = {};
  Object.keys(data || {}).forEach((k) => {
    stringData[k] = data[k] == null ? '' : String(data[k]);
  });
  stringData.title = title || '';
  stringData.body = body || '';
  const isCall = channelId === 'vymera-calls'
    || channelId === 'vymera-sys-call-v1'
    || stringData.type === 'incoming-call';
  try {
    // Firebase Admin → FCM HTTP v1 (sendEachForMulticast).
    // Both calls and messages use HIGH so a locked phone is woken
    // immediately. Call TTL stays short; message TTL covers a phone
    // that was offline.
    const message = {
      tokens,
      data: stringData,
      android: {
        priority: 'high',
        ttl: isCall ? 45 * 1000 : 60 * 60 * 1000,
        ...(isCall
          ? {}
          : {
              notification: {
                channelId: channelId || 'vymera-sys-msg-v5',
                // HIGH transport plus a visible notification wakes a locked phone.
                priority: 'high',
                defaultSound: true,
                defaultVibrateTimings: true,
                visibility: 'public',
              },
            }),
      },
      apns: {
        headers: {
          'apns-priority': '10',
          ...(isCall ? { 'apns-expiration': String(Math.floor(Date.now() / 1000) + 45) } : {}),
        },
        payload: {
          aps: {
            sound: 'default',
            contentAvailable: true,
            ...(isCall ? { interruptionLevel: 'time-sensitive' } : {}),
          },
        },
      },
    };
    if (!isCall) message.notification = { title, body };
    const result = await messaging.sendEachForMulticast(message);
    const fail = result?.failureCount || 0;
    const ok = result?.successCount || 0;
    if (fail) {
      (result.responses || []).forEach((r, i) => {
        if (!r.success) console.warn('FCM fail', tokens[i]?.slice(0, 18), r.error?.code || r.error?.message);
      });
    }
    return { sent: ok };
  } catch (e) {
    console.warn('FCM push failed:', e.message);
    return { sent: 0 };
  }
};

let webpushReady = false;
const initWebPush = () => {
  if (webpushReady) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  try {
    const webpush = require('web-push');
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || 'mailto:admin@vymera.app',
      pub,
      priv
    );
    webpushReady = true;
    return true;
  } catch (e) {
    console.warn('Web Push init failed:', e.message);
    return false;
  }
};

// Browser push (Vymera Web) via the standard Web Push protocol + VAPID.
const sendWebPush = async (userId, payload = {}) => {
  if (!initWebPush()) return { sent: 0 };
  try {
    const [rows] = await pool.execute(
      'SELECT id, endpoint, p256dh, auth FROM web_push_subscriptions WHERE userId = ?',
      [userId]
    );
    if (!rows.length) return { sent: 0 };
    const webpush = require('web-push');
    const body = {
      title: payload.title || 'Vymera',
      body: payload.body || 'New message',
      icon: payload.icon || 'https://api.vymera.app/og-share.png',
      badge: payload.badge || 'https://api.vymera.app/favicon.ico',
      tag: payload.tag || (payload.data?.type === 'incoming-call' ? 'vymera-call' : 'vymera-msg'),
      renotify: true,
      data: payload.data || {},
    };
    let sent = 0;
    await Promise.all(rows.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(body),
          { TTL: 3600 }
        );
        sent += 1;
      } catch (e) {
        // 404/410 = subscription expired — drop it so we stop trying.
        if (e.statusCode === 404 || e.statusCode === 410) {
          await pool.execute('DELETE FROM web_push_subscriptions WHERE id = ?', [sub.id]).catch(() => {});
        } else {
          console.warn('Web push failed:', e.statusCode || e.message);
        }
      }
    }));
    return { sent };
  } catch (e) {
    console.warn('sendWebPush failed:', e.message);
    return { sent: 0 };
  }
};

/**
 * Queue an on-device alert pull fallback, then fire Expo + FCM + Web Push.
 */
const sendPush = async (userId, payload = {}) => {
  if (!userId) return;
  try {
    const { enqueueAlert } = require('../../../shared/lib/alertQueue');
    // Queue keeps full content; the phone applies lock-screen privacy.
    await enqueueAlert(userId, payload);
  } catch (e) {
    console.warn('alert queue failed:', e.message);
  }
  try {
    const prefs = await loadNotifPrefs(userId);
    const safe = applyPrivacy(payload, prefs);
    const { expo, fcm } = await collectTokens(userId);
    if (!expo.length && !fcm.length) {
      console.warn('sendPush: no push tokens for user', String(userId).slice(0, 8));
    }
    const [expoRes, fcmRes, webRes] = await Promise.all([
      sendExpo(expo, safe),
      sendFcm(fcm, safe),
      sendWebPush(userId, safe),
    ]);
    console.log(
      'sendPush',
      String(userId).slice(0, 8),
      'expo',
      expo.length,
      '/',
      expoRes?.sent || 0,
      'fcm',
      fcm.length,
      '/',
      fcmRes?.sent || 0,
      'web',
      webRes?.sent || 0,
      safe?.data?.type || 'message'
    );
  } catch (e) {
    console.warn('sendPush failed:', e.message);
  }
};

module.exports = { sendPush, initFirebase };
