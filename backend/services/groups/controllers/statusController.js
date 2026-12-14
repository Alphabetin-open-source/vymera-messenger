const pool = require('../../../shared/db/connection');
const { formatUser } = require('../../../shared/lib/helpers');

const DAY = 24 * 60 * 60;

const ensureSchema = async () => {
  await pool.execute(`CREATE TABLE IF NOT EXISTS statuses (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    type TEXT NOT NULL,
    textContent TEXT,
    mediaUrl TEXT,
    background TEXT,
    caption TEXT,
    createdAt INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS status_views (
    statusId TEXT NOT NULL,
    viewerId TEXT NOT NULL,
    viewedAt INTEGER NOT NULL,
    PRIMARY KEY (statusId, viewerId)
  )`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS status_mentions (
    statusId TEXT NOT NULL,
    mentionedId TEXT NOT NULL,
    byUserId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (statusId, mentionedId, byUserId)
  )`);
  try { await pool.execute('ALTER TABLE statuses ADD COLUMN audioUrl TEXT'); } catch (e) {}
  try { await pool.execute('ALTER TABLE statuses ADD COLUMN duration INTEGER'); } catch (e) {}
  await pool.execute(`CREATE TABLE IF NOT EXISTS status_reactions (
    statusId TEXT NOT NULL,
    userId TEXT NOT NULL,
    emoji TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (statusId, userId)
  )`);
};

const shape = (row, viewed, mentions) => ({
  _id: row.id,
  id: row.id,
  userId: row.userId,
  type: row.type,
  text: row.textContent || '',
  mediaUrl: row.mediaUrl || '',
  audioUrl: row.audioUrl || '',
  duration: Number(row.duration) || 0,
  background: row.background || '#075E54',
  caption: row.caption || '',
  createdAt: new Date(row.createdAt * 1000).toISOString(),
  expiresAt: new Date(row.expiresAt * 1000).toISOString(),
  viewed: !!viewed,
  mentions: mentions || [],
});

const notifyTagged = (mentionedId, byName, statusId) => {
  try {
    const { sendExpoPush } = require('../../../socket/socketHandlers');
    sendExpoPush(mentionedId, {
      title: 'Status',
      body: `${byName || 'Someone'} tagged you in a status`,
      data: { type: 'status-mention', statusId },
      channelId: 'vymera-sys-msg-v2',
    });
  } catch (e) {}
};

exports.list = async (req, res) => {
  try {
    await ensureSchema();
    const now = Math.floor(Date.now() / 1000);
    await pool.execute('DELETE FROM statuses WHERE expiresAt <= ?', [now]);
    const me = req.user.id;
    const [rows] = await pool.execute(
      `SELECT * FROM statuses
       WHERE expiresAt > ?
         AND (
           userId = ?
           OR userId IN (SELECT senderId FROM chats WHERE receiverId = ?)
           OR userId IN (SELECT receiverId FROM chats WHERE senderId = ?)
           OR id IN (SELECT statusId FROM status_mentions WHERE mentionedId = ?)
         )
       ORDER BY createdAt ASC`,
      [now, me, me, me, me]
    );
    const ids = (rows || []).map((r) => r.id);
    const mentionMap = new Map();
    if (ids.length) {
      const marks = ids.map(() => '?').join(',');
      const [mentionRows] = await pool.execute(
        `SELECT * FROM status_mentions WHERE statusId IN (${marks})`,
        ids
      );
      for (const mention of mentionRows || []) {
        if (!mentionMap.has(mention.statusId)) mentionMap.set(mention.statusId, []);
        mentionMap.get(mention.statusId).push(mention);
      }
    }
    const userCache = new Map();
    const loadUser = async (id) => {
      if (!id) return null;
      if (userCache.has(id)) return userCache.get(id);
      const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [id]);
      const formatted = users[0] ? formatUser(users[0]) : null;
      userCache.set(id, formatted);
      return formatted;
    };
    const [seenRows] = await pool.execute(
      'SELECT statusId FROM status_views WHERE viewerId = ?',
      [me]
    );
    const seen = new Set((seenRows || []).map((r) => r.statusId));
    const byUser = new Map();
    for (const row of rows || []) {
      if (!byUser.has(row.userId)) byUser.set(row.userId, []);
      const rawMentions = mentionMap.get(row.id) || [];
      const mentions = [];
      for (const mention of rawMentions) {
        const person = await loadUser(mention.mentionedId);
        const by = await loadUser(mention.byUserId);
        if (person) mentions.push({ user: person, by, you: mention.mentionedId === me });
      }
      byUser.get(row.userId).push(shape(row, seen.has(row.id) || row.userId === me, mentions));
    }
    const mine = byUser.get(me) || [];
    const updates = [];
    for (const [userId, statuses] of byUser.entries()) {
      if (userId === me) continue;
      const person = await loadUser(userId);
      if (!person) continue;
      const unseen = statuses.filter((s) => !s.viewed).length;
      const tagged = statuses.some((s) => (s.mentions || []).some((m) => m.you));
      updates.push({
        user: person,
        statuses,
        unseen,
        tagged,
      });
    }
    updates.sort((a, b) => {
      if (a.unseen !== b.unseen) return b.unseen - a.unseen;
      const at = new Date(a.statuses[a.statuses.length - 1].createdAt).getTime();
      const bt = new Date(b.statuses[b.statuses.length - 1].createdAt).getTime();
      return bt - at;
    });
    res.json({ success: true, mine, updates });
  } catch (error) {
    console.error('List status error:', error);
    res.status(500).json({ success: false, message: 'Failed to load status' });
  }
};

exports.create = async (req, res) => {
  try {
    await ensureSchema();
    const { type, text, mediaUrl, background, caption, audioUrl, duration, mentionIds } = req.body || {};
    const kind = type === 'image' || type === 'video' ? type : 'text';
    if (kind === 'text' && !String(text || '').trim()) {
      return res.status(400).json({ success: false, message: 'Write a status first' });
    }
    if (kind !== 'text' && !mediaUrl) {
      return res.status(400).json({ success: false, message: 'Add a photo or video first' });
    }
    if (kind === 'video' && Number(duration) > 30) {
      return res.status(400).json({ success: false, message: 'Status videos can be up to 30 seconds' });
    }
    const id = require('uuid').v4();
    const createdAt = Math.floor(Date.now() / 1000);
    const expiresAt = createdAt + DAY;
    await pool.execute(
      `INSERT INTO statuses (id, userId, type, textContent, mediaUrl, background, caption, createdAt, expiresAt, audioUrl, duration)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.user.id,
        kind,
        String(text || '').slice(0, 700),
        mediaUrl || '',
        background || '#075E54',
        String(caption || '').slice(0, 300),
        createdAt,
        expiresAt,
        audioUrl || '',
        Math.min(30, Math.max(0, Number(duration) || 0)),
      ]
    );
    const names = [];
    const [meRows] = await pool.execute('SELECT fullName FROM users WHERE id = ?', [req.user.id]);
    const myName = meRows[0]?.fullName || 'Someone';
    for (const mentionedId of Array.isArray(mentionIds) ? mentionIds : []) {
      if (!mentionedId || mentionedId === req.user.id) continue;
      await pool.execute(
        'INSERT OR IGNORE INTO status_mentions (statusId, mentionedId, byUserId, createdAt) VALUES (?, ?, ?, ?)',
        [id, mentionedId, req.user.id, createdAt]
      );
      notifyTagged(mentionedId, myName, id);
      names.push(mentionedId);
    }
    res.json({
      success: true,
      status: shape({
        id,
        userId: req.user.id,
        type: kind,
        textContent: text || '',
        mediaUrl: mediaUrl || '',
        audioUrl: audioUrl || '',
        duration: Math.min(30, Math.max(0, Number(duration) || 0)),
        background: background || '#075E54',
        caption: caption || '',
        createdAt,
        expiresAt,
      }, true),
    });
  } catch (error) {
    console.error('Create status error:', error);
    res.status(500).json({ success: false, message: 'Failed to post status' });
  }
};

exports.view = async (req, res) => {
  try {
    await ensureSchema();
    const { id } = req.params;
    const [rows] = await pool.execute('SELECT userId FROM statuses WHERE id = ?', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Status expired' });
    if (rows[0].userId === req.user.id) return res.json({ success: true });
    await pool.execute(
      'INSERT OR IGNORE INTO status_views (statusId, viewerId, viewedAt) VALUES (?, ?, ?)',
      [id, req.user.id, Math.floor(Date.now() / 1000)]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('View status error:', error);
    res.status(500).json({ success: false, message: 'Failed to mark status seen' });
  }
};

exports.viewers = async (req, res) => {
  try {
    await ensureSchema();
    const { id } = req.params;
    const [rows] = await pool.execute('SELECT userId FROM statuses WHERE id = ?', [id]);
    if (!rows[0] || rows[0].userId !== req.user.id) {
      return res.status(404).json({ success: false, message: 'Status not found' });
    }
    const [views] = await pool.execute(
      'SELECT viewerId, viewedAt FROM status_views WHERE statusId = ? ORDER BY viewedAt DESC',
      [id]
    );
    const people = [];
    for (const view of views || []) {
      const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [view.viewerId]);
      if (!users[0]) continue;
      people.push({
        user: formatUser(users[0]),
        viewedAt: new Date(view.viewedAt * 1000).toISOString(),
      });
    }
    res.json({ success: true, viewers: people });
  } catch (error) {
    console.error('Status viewers error:', error);
    res.status(500).json({ success: false, message: 'Failed to load viewers' });
  }
};

exports.tag = async (req, res) => {
  try {
    await ensureSchema();
    const { id } = req.params;
    const mentionedId = req.body?.userId;
    if (!mentionedId) return res.status(400).json({ success: false, message: 'Choose someone to tag' });
    const [rows] = await pool.execute('SELECT * FROM statuses WHERE id = ? AND expiresAt > ?', [id, Math.floor(Date.now() / 1000)]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Status expired' });
    const now = Math.floor(Date.now() / 1000);
    await pool.execute(
      'INSERT OR IGNORE INTO status_mentions (statusId, mentionedId, byUserId, createdAt) VALUES (?, ?, ?, ?)',
      [id, mentionedId, req.user.id, now]
    );
    const [meRows] = await pool.execute('SELECT fullName FROM users WHERE id = ?', [req.user.id]);
    notifyTagged(mentionedId, meRows[0]?.fullName || 'Someone', id);
    res.json({ success: true });
  } catch (error) {
    console.error('Tag status error:', error);
    res.status(500).json({ success: false, message: 'Could not tag that person' });
  }
};

exports.remove = async (req, res) => {
  try {
    await ensureSchema();
    const { id } = req.params;
    await pool.execute('DELETE FROM statuses WHERE id = ? AND userId = ?', [id, req.user.id]);
    await pool.execute('DELETE FROM status_views WHERE statusId = ?', [id]);
    await pool.execute('DELETE FROM status_mentions WHERE statusId = ?', [id]);
    try { await pool.execute('DELETE FROM status_reactions WHERE statusId = ?', [id]); } catch (e) {}
    res.json({ success: true });
  } catch (error) {
    console.error('Delete status error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete status' });
  }
};

const ALLOWED_STATUS_EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏', '😍', '😡'];

exports.react = async (req, res) => {
  try {
    await ensureSchema();
    const { id } = req.params;
    const emoji = String(req.body?.emoji || '').trim();
    if (!ALLOWED_STATUS_EMOJI.includes(emoji)) {
      return res.status(400).json({ success: false, message: 'Pick a reaction emoji' });
    }
    const [rows] = await pool.execute(
      'SELECT * FROM statuses WHERE id = ? AND expiresAt > ?',
      [id, Math.floor(Date.now() / 1000)]
    );
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Status expired' });
    const now = Math.floor(Date.now() / 1000);
    await pool.execute(
      `INSERT INTO status_reactions (statusId, userId, emoji, createdAt) VALUES (?, ?, ?, ?)
       ON CONFLICT(statusId, userId) DO UPDATE SET emoji = excluded.emoji, createdAt = excluded.createdAt`,
      [id, req.user.id, emoji, now]
    );
    // Notify status owner (skip self).
    if (String(rows[0].userId) !== String(req.user.id)) {
      try {
        const { sendPush } = require('../../notify/services/pushService');
        const [me] = await pool.execute('SELECT fullName FROM users WHERE id = ?', [req.user.id]);
        await sendPush(rows[0].userId, {
          title: me[0]?.fullName || 'Someone',
          body: `Reacted ${emoji} to your status`,
          data: { type: 'status-reaction', statusId: id, emoji },
        });
      } catch (e) {}
    }
    res.json({ success: true, emoji });
  } catch (error) {
    console.error('Status react error:', error);
    res.status(500).json({ success: false, message: 'Could not send reaction' });
  }
};

exports.listReactions = async (req, res) => {
  try {
    await ensureSchema();
    const { id } = req.params;
    const [rows] = await pool.execute('SELECT * FROM statuses WHERE id = ?', [id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Status not found' });
    if (String(rows[0].userId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only the owner can see reactions' });
    }
    const [reacts] = await pool.execute(
      'SELECT userId, emoji, createdAt FROM status_reactions WHERE statusId = ? ORDER BY createdAt DESC',
      [id]
    );
    const people = [];
    for (const r of reacts || []) {
      const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [r.userId]);
      if (users[0]) {
        people.push({
          user: formatUser(users[0]),
          emoji: r.emoji,
          createdAt: new Date(r.createdAt * 1000).toISOString(),
        });
      }
    }
    res.json({ success: true, reactions: people });
  } catch (error) {
    console.error('Status reactions error:', error);
    res.status(500).json({ success: false, message: 'Failed to load reactions' });
  }
};

/** Builtin free/demo catalog with Hindi / Punjabi / English categories. */
const BUILTIN_STATUS_SONGS = [
  { id: 'h1', title: 'Dil Ki Dhun', artist: 'Vymera India', category: 'hindi', lang: 'hindi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
  { id: 'h2', title: 'Shaam Savera', artist: 'Vymera India', category: 'hindi', lang: 'hindi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3' },
  { id: 'h3', title: 'Mumbai Nights', artist: 'Vymera India', category: 'hindi', lang: 'hindi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
  { id: 'h4', title: 'Yeh Lamha', artist: 'Vymera India', category: 'hindi', lang: 'hindi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3' },
  { id: 'h5', title: 'Baarish Ki Boondein', artist: 'Vymera India', category: 'hindi', lang: 'hindi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3' },
  { id: 'h6', title: 'Safar', artist: 'Vymera India', category: 'hindi', lang: 'hindi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3' },
  { id: 'p1', title: 'Bhangra Pulse', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-7.mp3' },
  { id: 'p2', title: 'Jatt Vibes', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3' },
  { id: 'p3', title: 'Lahore Lights', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-9.mp3' },
  { id: 'p4', title: 'Gill Beat', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-10.mp3' },
  { id: 'p5', title: 'Sardar Step', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-11.mp3' },
  { id: 'e1', title: 'Sunrise Drive', artist: 'Vymera Mix', category: 'english', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-12.mp3' },
  { id: 'e2', title: 'City Pulse', artist: 'Vymera Mix', category: 'english', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-13.mp3' },
  { id: 'e3', title: 'Open Road', artist: 'Vymera Mix', category: 'english', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-14.mp3' },
  { id: 'c1', title: 'Soft Horizon', artist: 'Vymera Mix', category: 'chill', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-15.mp3' },
  { id: 'c2', title: 'Quiet Hours', artist: 'Vymera Mix', category: 'chill', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-16.mp3' },
  { id: 'b1', title: 'Neon Walk', artist: 'Vymera Mix', category: 'beats', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
  { id: 'b2', title: 'Rush Hour', artist: 'Vymera Mix', category: 'beats', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
  { id: 'y1', title: 'Weekend Light', artist: 'Vymera Mix', category: 'happy', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3' },
  { id: 'y2', title: 'Clear Skies', artist: 'Vymera Mix', category: 'happy', lang: 'english', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-9.mp3' },
];

const jamendoSearch = async (clientId, search, category) => {
  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    limit: '25',
    include: 'musicinfo',
    audioformat: 'mp32',
    search: search,
  });
  const resp = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params.toString()}`);
  const json = await resp.json();
  return (json?.results || []).map((t) => ({
    id: `jam-${category}-${t.id}`,
    title: t.name || 'Track',
    artist: t.artist_name || 'Artist',
    category,
    lang: category,
    duration: Math.min(30, Math.round(Number(t.duration) || 30)),
    url: t.audio || t.audiodownload || '',
  })).filter((t) => t.url);
};

exports.listSongs = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const clientId = process.env.JAMENDO_CLIENT_ID || process.env.STATUS_MUSIC_CLIENT_ID;
    if (clientId) {
      try {
        let results = [];
        if (q) {
          results = await jamendoSearch(clientId, q, 'all');
        } else {
          const batches = await Promise.all([
            jamendoSearch(clientId, 'hindi indian bollywood', 'hindi'),
            jamendoSearch(clientId, 'punjabi bhangra', 'punjabi'),
            jamendoSearch(clientId, 'english pop', 'english'),
            jamendoSearch(clientId, 'chill lounge', 'chill'),
            jamendoSearch(clientId, 'beats electronic', 'beats'),
          ]);
          const seen = new Set();
          batches.flat().forEach((t) => {
            if (seen.has(t.url)) return;
            seen.add(t.url);
            results.push(t);
          });
        }
        if (results.length) {
          return res.json({ success: true, source: 'jamendo', songs: results });
        }
      } catch (e) {
        console.warn('Jamendo songs failed:', e.message);
      }
    }
    const lower = q.toLowerCase();
    const songs = !lower
      ? BUILTIN_STATUS_SONGS
      : BUILTIN_STATUS_SONGS.filter((s) =>
        s.title.toLowerCase().includes(lower)
        || s.artist.toLowerCase().includes(lower)
        || String(s.lang || '').includes(lower)
        || String(s.category || '').includes(lower)
      );
    res.json({ success: true, source: 'builtin', songs });
  } catch (error) {
    console.error('List status songs error:', error);
    res.status(500).json({ success: false, message: 'Could not load songs', songs: BUILTIN_STATUS_SONGS });
  }
};
