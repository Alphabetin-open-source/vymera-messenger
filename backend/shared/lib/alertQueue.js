const pool = require('../db/connection');

let ready = null;

const ensure = () => {
  if (!ready) {
    ready = pool.execute(
      `CREATE TABLE IF NOT EXISTS alert_queue (
        id TEXT PRIMARY KEY,
        userId TEXT NOT NULL,
        kind TEXT,
        title TEXT,
        body TEXT,
        payload TEXT,
        createdAt TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    ).catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
};

const enqueueAlert = async (userId, { title, body, data, channelId } = {}) => {
  if (!userId) return;
  await ensure();
  const id = require('crypto').randomUUID();
  const kind = (data && data.type === 'incoming-call')
    ? 'incoming-call'
    : ((data && data.type) || ((channelId === 'vymera-calls' || channelId === 'vymera-sys-call-v1') ? 'call' : 'message'));
  await pool.execute(
    'INSERT INTO alert_queue (id, userId, kind, title, body, payload) VALUES (?, ?, ?, ?, ?, ?)',
    [id, String(userId), kind, title || 'Vymera', body || '', JSON.stringify(data || {})]
  );
  const [stored] = await pool.execute(
    'SELECT id FROM alert_queue WHERE userId = ? ORDER BY createdAt DESC',
    [String(userId)]
  );
  for (const row of stored.slice(30)) {
    await pool.execute('DELETE FROM alert_queue WHERE id = ?', [row.id]);
  }
};

// Keep short — late Doze polls must not ring a call that already ended.
const CALL_ALERT_MAX_AGE_MS = 45 * 1000;

const takeAlerts = async (userId) => {
  await ensure();
  const [rows] = await pool.execute(
    'SELECT * FROM alert_queue WHERE userId = ? ORDER BY createdAt ASC LIMIT 20',
    [String(userId)]
  );
  const now = Date.now();
  const keep = [];
  for (const row of rows) {
    // Age-filter BEFORE delete so a late Doze poll does not burn a fresh call.
    if (row.kind === 'incoming-call') {
      let payload = {};
      try { payload = JSON.parse(row.payload || '{}'); } catch (e) {}
      const fromPayload = payload.createdAt != null ? Number(payload.createdAt) : NaN;
      const fromRow = row.createdAt ? new Date(row.createdAt).getTime() : NaN;
      const created = Number.isFinite(fromPayload) && fromPayload > 0
        ? fromPayload
        : (Number.isFinite(fromRow) ? fromRow : NaN);
      // Missing / unreadable time used to look "fresh" and rang long after hang-up.
      if (!Number.isFinite(created) || created <= 0 || (now - created) > CALL_ALERT_MAX_AGE_MS) {
        await pool.execute('DELETE FROM alert_queue WHERE id = ?', [row.id]);
        continue;
      }
      // Drop invites whose call already left ringing — stops stuck "User busy"
      // and late rings after hang-up.
      if (payload.callId) {
        try {
          const [calls] = await pool.execute(
            'SELECT status FROM calls WHERE id = ?',
            [String(payload.callId)]
          );
          const st = String(calls[0]?.status || '').toLowerCase();
          if (st && !['initiated', 'ringing'].includes(st)) {
            await pool.execute('DELETE FROM alert_queue WHERE id = ?', [row.id]);
            continue;
          }
        } catch (e) {}
      }
    }
    await pool.execute('DELETE FROM alert_queue WHERE id = ?', [row.id]);
    keep.push(row);
  }
  return keep.map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    payload: row.payload || '{}',
  }));
};

/** Drop queued message/channel/group banners once this phone already has them. */
const dropConversationAlerts = async (userId, { chatId, groupId, channelId, messageId } = {}) => {
  if (!userId) return;
  const chat = chatId ? String(chatId) : '';
  const group = groupId ? String(groupId) : '';
  const channel = channelId ? String(channelId) : '';
  const mid = messageId ? String(messageId) : '';
  if (!chat && !group && !channel && !mid) return;
  await ensure();
  const [rows] = await pool.execute(
    'SELECT id, kind, payload FROM alert_queue WHERE userId = ?',
    [String(userId)]
  );
  for (const row of rows) {
    if (row.kind === 'incoming-call') continue;
    let payload = {};
    try { payload = JSON.parse(row.payload || '{}'); } catch (e) {}
    if (mid) {
      const rowId = String(payload.messageId || payload.postId || '');
      if (rowId && rowId === mid) {
        await pool.execute('DELETE FROM alert_queue WHERE id = ?', [row.id]);
      }
      continue;
    }
    const hit = (chat && String(payload.chatId || '') === chat)
      || (group && String(payload.groupId || '') === group)
      || (channel && String(payload.channelId || '') === channel);
    if (hit) await pool.execute('DELETE FROM alert_queue WHERE id = ?', [row.id]);
  }
};

const dropCallAlerts = async (userId, callId) => {
  if (!userId || !callId) return;
  await ensure();
  const [rows] = await pool.execute(
    'SELECT id, payload FROM alert_queue WHERE userId = ?',
    [String(userId)]
  );
  for (const row of rows) {
    let payload = {};
    try { payload = JSON.parse(row.payload || '{}'); } catch (e) {}
    if (payload.callId === callId || String(payload.callId) === String(callId)) {
      await pool.execute('DELETE FROM alert_queue WHERE id = ?', [row.id]);
    }
  }
};

module.exports = { enqueueAlert, takeAlerts, dropCallAlerts, dropConversationAlerts };
