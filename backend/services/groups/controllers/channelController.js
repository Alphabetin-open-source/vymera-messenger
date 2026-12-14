const { v4: uuidv4 } = require('uuid');
const pool = require('../../../shared/db/connection');
const { formatUser } = require('../../../shared/lib/helpers');

const VERIFY_FOLLOWER_THRESHOLD = 100000;
const PUBLIC_BASE = (process.env.PUBLIC_WEB_BASE || 'https://api.vymera.app').replace(/\/$/, '');

let schemaReady = false;
const truthyFlag = (v) => v === true || v === 1 || v === '1';

const ensureSchema = async () => {
  if (schemaReady) return;
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      name TEXT NOT NULL,
      username TEXT UNIQUE,
      description TEXT,
      avatar TEXT,
      coverImage TEXT,
      category TEXT,
      tags TEXT,
      purpose TEXT,
      isPublic INTEGER DEFAULT 1,
      isVerified INTEGER DEFAULT 0,
      isOfficial INTEGER DEFAULT 0,
      subscriberCount INTEGER DEFAULT 0,
      viewCount INTEGER DEFAULT 0,
      postCount INTEGER DEFAULT 0,
      createdAt INTEGER,
      updatedAt INTEGER
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS channel_subscribers (
      id TEXT PRIMARY KEY,
      channelId TEXT NOT NULL,
      userId TEXT NOT NULL,
      subscribedAt INTEGER,
      isMuted INTEGER DEFAULT 0,
      notificationEnabled INTEGER DEFAULT 1,
      UNIQUE(channelId, userId)
    )
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS channel_posts (
      id TEXT PRIMARY KEY,
      channelId TEXT NOT NULL,
      authorId TEXT NOT NULL,
      content TEXT,
      mediaUrl TEXT,
      mediaUrls TEXT,
      mediaMetadata TEXT,
      postType TEXT DEFAULT 'text',
      isPinned INTEGER DEFAULT 0,
      publishedAt INTEGER,
      viewCount INTEGER DEFAULT 0,
      likeCount INTEGER DEFAULT 0
    )
  `);
  // Older DBs may miss columns that CREATE IF NOT EXISTS will not add.
  try { await pool.execute('ALTER TABLE channels ADD COLUMN purpose TEXT'); } catch (e) {}
  const postCols = [
    ['mediaUrl', 'TEXT'],
    ['mediaUrls', 'TEXT'],
    ['mediaMetadata', 'TEXT'],
    ['postType', 'TEXT'],
    ['isPinned', 'INTEGER DEFAULT 0'],
    ['publishedAt', 'INTEGER'],
    ['viewCount', 'INTEGER DEFAULT 0'],
    ['likeCount', 'INTEGER DEFAULT 0'],
    ['authorId', 'TEXT'],
    ['content', 'TEXT'],
  ];
  for (const [name, type] of postCols) {
    try { await pool.execute(`ALTER TABLE channel_posts ADD COLUMN ${name} ${type}`); } catch (e) {}
  }
  schemaReady = true;
};

const nowSec = () => Math.floor(Date.now() / 1000);

const publicChannel = (row, extras = {}) => {
  if (!row) return null;
  return {
    id: row.id,
    _id: row.id,
    name: row.name,
    username: row.username,
    description: row.description || '',
    purpose: row.purpose || row.description || '',
    avatar: row.avatar || null,
    coverImage: row.coverImage || null,
    category: row.category || 'Updates',
    isPublic: !!(row.isPublic === 1 || row.isPublic === true),
    isVerified: !!(row.isVerified === 1 || row.isVerified === true) || !!(row.isOfficial === 1 || row.isOfficial === true),
    isOfficial: !!(row.isOfficial === 1 || row.isOfficial === true),
    subscriberCount: Number(row.subscriberCount || 0),
    postCount: Number(row.postCount || 0),
    ownerId: row.ownerId,
    createdAt: row.createdAt,
    inviteUrl: row.username ? `${PUBLIC_BASE}/c/${encodeURIComponent(row.username)}` : `${PUBLIC_BASE}/c/${row.id}`,
    ...extras,
  };
};

const isOwnerOrAdmin = async (channel, userId, isAdminFlag) => {
  if (!channel) return false;
  if (String(channel.ownerId) === String(userId)) return true;
  if (truthyFlag(isAdminFlag)) return true;
  return false;
};

const maybeAutoVerify = async (channelId) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    const ch = rows[0];
    if (!ch || truthyFlag(ch.isOfficial) || truthyFlag(ch.isVerified)) return;
    if (Number(ch.subscriberCount || 0) >= VERIFY_FOLLOWER_THRESHOLD) {
      await pool.execute('UPDATE channels SET isVerified = 1, updatedAt = ? WHERE id = ?', [nowSec(), channelId]);
    }
  } catch (e) {}
};

/** Every account follows the official Vymera channel (WhatsApp-style). */
const subscribeAllUsersToOfficial = async (channelId) => {
  if (!channelId) return;
  const ts = nowSec();
  const [users] = await pool.execute('SELECT id FROM users');
  for (const u of users || []) {
    try {
      const [existing] = await pool.execute(
        'SELECT id FROM channel_subscribers WHERE channelId = ? AND userId = ?',
        [channelId, u.id]
      );
      if (existing[0]) continue;
      await pool.execute(
        `INSERT INTO channel_subscribers (id, channelId, userId, subscribedAt, isMuted, notificationEnabled)
         VALUES (?, ?, ?, ?, 0, 1)`,
        [uuidv4(), channelId, u.id, ts]
      );
    } catch (e) {}
  }
  const [countRows] = await pool.execute(
    'SELECT COUNT(*) as c FROM channel_subscribers WHERE channelId = ?',
    [channelId]
  );
  await pool.execute(
    'UPDATE channels SET subscriberCount = ?, updatedAt = ? WHERE id = ?',
    [Number(countRows[0]?.c || 0), ts, channelId]
  );
};

exports.subscribeUserToOfficial = async (userId) => {
  if (!userId) return;
  try {
    await ensureSchema();
    const id = await exports.ensureOfficialChannel();
    if (!id) return;
    const ts = nowSec();
    const [existing] = await pool.execute(
      'SELECT id FROM channel_subscribers WHERE channelId = ? AND userId = ?',
      [id, userId]
    );
    if (existing[0]) return;
    await pool.execute(
      `INSERT INTO channel_subscribers (id, channelId, userId, subscribedAt, isMuted, notificationEnabled)
       VALUES (?, ?, ?, ?, 0, 1)`,
      [uuidv4(), id, userId, ts]
    );
    await pool.execute(
      'UPDATE channels SET subscriberCount = subscriberCount + 1, updatedAt = ? WHERE id = ?',
      [ts, id]
    );
  } catch (e) {
    console.warn('subscribeUserToOfficial', e.message);
  }
};

exports.ensureSchema = ensureSchema;

exports.ensureOfficialChannel = async () => {
  await ensureSchema();
  const phone = String(process.env.OFFICIAL_CHANNEL_PHONE || '8929808808').replace(/\D/g, '');
  const [users] = await pool.execute(
    `SELECT * FROM users WHERE replace(replace(mobileNumber, ' ', ''), '+', '') LIKE ? OR mobileNumber = ? LIMIT 1`,
    [`%${phone}`, phone]
  );
  let owner = users[0];
  if (!owner) {
    // Soft-find by trailing digits (country code variants).
    const [all] = await pool.execute('SELECT id, mobileNumber, isAdmin, fullName FROM users');
    owner = (all || []).find((u) => String(u.mobileNumber || '').replace(/\D/g, '').endsWith(phone));
  }
  if (!owner) {
    // Keep an official channel even before the manage phone registers —
    // attach to platform admin for now; ownership moves when the phone joins.
    const [admins] = await pool.execute(
      `SELECT * FROM users WHERE isAdmin = 1 OR isAdmin = '1' ORDER BY id LIMIT 1`
    );
    owner = admins[0] || null;
  }
  if (!owner) {
    console.warn(`[channels] Official owner phone ${phone} not found yet — channel seed skipped`);
    return null;
  }
  // Elevate the designated phone as platform admin so they can manage /admin too.
  const ownerDigits = String(owner.mobileNumber || '').replace(/\D/g, '');
  if (ownerDigits.endsWith(phone) || ownerDigits === phone) {
    try {
      await pool.execute('UPDATE users SET isAdmin = 1 WHERE id = ?', [owner.id]);
    } catch (e) {}
  }

  const [existing] = await pool.execute(
    `SELECT * FROM channels WHERE isOfficial = 1 OR username = 'vymera' LIMIT 1`
  );
  const ts = nowSec();
  if (existing[0]) {
    await pool.execute(
      `UPDATE channels SET ownerId = ?, name = ?, username = ?, description = ?, purpose = ?,
       isOfficial = 1, isVerified = 1, isPublic = 1, updatedAt = ? WHERE id = ?`,
      [
        owner.id,
        'Vymera',
        'vymera',
        'Official updates, tips and announcements from the Vymera team.',
        'Get product news, safety tips and feature highlights from Vymera. Only channel admins can post. Followers cannot see each other.',
        ts,
        existing[0].id,
      ]
    );
    // Ensure owner is subscribed.
    try {
      await pool.execute(
        `INSERT OR IGNORE INTO channel_subscribers (id, channelId, userId, subscribedAt, isMuted, notificationEnabled)
         VALUES (?, ?, ?, ?, 0, 1)`,
        [uuidv4(), existing[0].id, owner.id, ts]
      );
    } catch (e) {}
    try { await subscribeAllUsersToOfficial(existing[0].id); } catch (e) {}
    return existing[0].id;
  }

  const id = 'channel-vymera-official';
  await pool.execute(
    `INSERT INTO channels (id, ownerId, name, username, description, purpose, category, isPublic, isVerified, isOfficial, subscriberCount, viewCount, postCount, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 0, 0, 0, ?, ?)`,
    [
      id,
      owner.id,
      'Vymera',
      'vymera',
      'Official updates, tips and announcements from the Vymera team.',
      'Get product news, safety tips and feature highlights from Vymera. Only channel admins can post. Followers cannot see each other.',
      'Official',
      ts,
      ts,
    ]
  );
  await pool.execute(
    `INSERT OR IGNORE INTO channel_subscribers (id, channelId, userId, subscribedAt, isMuted, notificationEnabled)
     VALUES (?, ?, ?, ?, 0, 1)`,
    [uuidv4(), id, owner.id, ts]
  );
  await pool.execute('UPDATE channels SET subscriberCount = 1 WHERE id = ?', [id]);
  console.log(`[channels] Official Vymera channel ready (owner ${owner.id})`);
  try { await subscribeAllUsersToOfficial(id); } catch (e) {}
  return id;
};

exports.createChannel = async (req, res) => {
  try {
    await ensureSchema();
    const userId = req.user.id;
    const { name, username, description, purpose, category, isPublic } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Channel name is required' });
    }
    const channelId = uuidv4();
    const handle = String(username || name).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30) || `ch${Date.now()}`;
    const ts = nowSec();
    await pool.execute(
      `INSERT INTO channels (id, ownerId, name, username, description, purpose, category, isPublic, isVerified, isOfficial, subscriberCount, viewCount, postCount, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, 0, 0, ?, ?)`,
      [
        channelId,
        userId,
        String(name).trim(),
        handle,
        description || '',
        purpose || description || '',
        category || 'General',
        isPublic === false ? 0 : 1,
        ts,
        ts,
      ]
    );
    await pool.execute(
      `INSERT INTO channel_subscribers (id, channelId, userId, subscribedAt, isMuted, notificationEnabled)
       VALUES (?, ?, ?, ?, 0, 1)`,
      [uuidv4(), channelId, userId, ts]
    );
    res.json({ success: true, channelId, channel: publicChannel({
      id: channelId, ownerId: userId, name, username: handle, description, purpose, category,
      isPublic: 1, isVerified: 0, isOfficial: 0, subscriberCount: 1, postCount: 0, createdAt: ts,
    }), subscribed: true });
  } catch (error) {
    console.error('createChannel', error);
    res.status(500).json({ success: false, message: error.message?.includes('UNIQUE') ? 'Username taken' : 'Failed to create channel' });
  }
};

exports.listChannels = async (req, res) => {
  try {
    await ensureSchema();
    // Soft re-seed if admin phone registered after boot.
    try { await exports.ensureOfficialChannel(); } catch (e) {}
    const me = req.user?.id;
    const [rows] = await pool.execute(
      `SELECT * FROM channels WHERE isPublic = 1 OR isOfficial = 1 ORDER BY isOfficial DESC, subscriberCount DESC, updatedAt DESC LIMIT 100`
    );
    let subscribed = new Set();
    if (me) {
      const [subs] = await pool.execute('SELECT channelId FROM channel_subscribers WHERE userId = ?', [me]);
      subscribed = new Set((subs || []).map((s) => s.channelId));
    }
    res.json({
      success: true,
      channels: (rows || []).map((r) => publicChannel(r, {
        joined: subscribed.has(r.id),
        isOwner: me ? String(r.ownerId) === String(me) : false,
      })),
    });
  } catch (error) {
    console.error('listChannels', error);
    res.status(500).json({ success: false, message: 'Failed to list channels' });
  }
};

exports.getChannel = async (req, res) => {
  try {
    await ensureSchema();
    const { channelId } = req.params;
    const me = req.user?.id;
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ? OR username = ?', [channelId, channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    let joined = false;
    if (me) {
      const [subs] = await pool.execute(
        'SELECT id FROM channel_subscribers WHERE channelId = ? AND userId = ?',
        [rows[0].id, me]
      );
      joined = !!subs[0];
    }
    // WhatsApp: followers never get a public roster — only count + info.
    res.json({
      success: true,
      channel: publicChannel(rows[0], {
        joined,
        isOwner: me ? String(rows[0].ownerId) === String(me) : false,
        canManage: me
        ? (String(rows[0].ownerId) === String(me) || truthyFlag(req.user?.isAdmin))
        : false,
      }),
    });
  } catch (error) {
    console.error('getChannel', error);
    res.status(500).json({ success: false, message: 'Failed to get channel' });
  }
};

exports.updateChannel = async (req, res) => {
  try {
    await ensureSchema();
    const { channelId } = req.params;
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    if (!(await isOwnerOrAdmin(rows[0], req.user.id, req.user.isAdmin))) {
      return res.status(403).json({ success: false, message: 'Only channel admin can update' });
    }
    const name = req.body.name ?? rows[0].name;
    const description = req.body.description ?? rows[0].description;
    const purpose = req.body.purpose ?? rows[0].purpose ?? description;
    const category = req.body.category ?? rows[0].category;
    const avatar = req.body.avatar ?? rows[0].avatar;
    let isVerified = rows[0].isVerified;
    // Platform admin can grant / revoke blue tick (official stays verified).
    if (req.body.isVerified !== undefined && truthyFlag(req.user.isAdmin)) {
      isVerified = req.body.isVerified ? 1 : 0;
    }
    if (truthyFlag(rows[0].isOfficial)) isVerified = 1;
    await pool.execute(
      `UPDATE channels SET name = ?, description = ?, purpose = ?, category = ?, avatar = ?, isVerified = ?, updatedAt = ? WHERE id = ?`,
      [name, description, purpose, category, avatar, isVerified ? 1 : 0, nowSec(), channelId]
    );
    await maybeAutoVerify(channelId);
    const [fresh] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    res.json({ success: true, channel: publicChannel(fresh[0]) });
  } catch (error) {
    console.error('updateChannel', error);
    res.status(500).json({ success: false, message: 'Failed to update channel' });
  }
};

exports.deleteChannel = async (req, res) => {
  try {
    await ensureSchema();
    const { channelId } = req.params;
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    if (!(await isOwnerOrAdmin(rows[0], req.user.id, req.user.isAdmin))) {
      return res.status(403).json({ success: false, message: 'Only channel admin can delete' });
    }
    if (rows[0].isOfficial) {
      return res.status(403).json({ success: false, message: 'Official Vymera channel cannot be deleted' });
    }
    await pool.execute('DELETE FROM channel_posts WHERE channelId = ?', [channelId]);
    await pool.execute('DELETE FROM channel_subscribers WHERE channelId = ?', [channelId]);
    await pool.execute('DELETE FROM channels WHERE id = ?', [channelId]);
    res.json({ success: true });
  } catch (error) {
    console.error('deleteChannel', error);
    res.status(500).json({ success: false, message: 'Failed to delete channel' });
  }
};

exports.subscribeToChannel = async (req, res) => {
  try {
    await ensureSchema();
    const userId = req.user.id;
    const { channelId } = req.params;
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    const ts = nowSec();
    const [existing] = await pool.execute(
      'SELECT id FROM channel_subscribers WHERE channelId = ? AND userId = ?',
      [channelId, userId]
    );
    if (!existing[0]) {
      await pool.execute(
        `INSERT INTO channel_subscribers (id, channelId, userId, subscribedAt, isMuted, notificationEnabled)
         VALUES (?, ?, ?, ?, 0, 1)`,
        [uuidv4(), channelId, userId, ts]
      );
      await pool.execute(
        'UPDATE channels SET subscriberCount = subscriberCount + 1, updatedAt = ? WHERE id = ?',
        [ts, channelId]
      );
      await maybeAutoVerify(channelId);
    }
    res.json({ success: true, joined: true });
  } catch (error) {
    console.error('subscribe', error);
    res.status(500).json({ success: false, message: 'Failed to join channel' });
  }
};

exports.unsubscribeFromChannel = async (req, res) => {
  try {
    await ensureSchema();
    const userId = req.user.id;
    const { channelId } = req.params;
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    if (String(rows[0].ownerId) === String(userId)) {
      return res.status(400).json({ success: false, message: 'Channel admin stays followed' });
    }
    const [existing] = await pool.execute(
      'SELECT id FROM channel_subscribers WHERE channelId = ? AND userId = ?',
      [channelId, userId]
    );
    if (existing[0]) {
      await pool.execute('DELETE FROM channel_subscribers WHERE channelId = ? AND userId = ?', [channelId, userId]);
      await pool.execute(
        'UPDATE channels SET subscriberCount = CASE WHEN subscriberCount > 0 THEN subscriberCount - 1 ELSE 0 END, updatedAt = ? WHERE id = ?',
        [nowSec(), channelId]
      );
    }
    res.json({ success: true, joined: false });
  } catch (error) {
    console.error('unsubscribe', error);
    res.status(500).json({ success: false, message: 'Failed to leave channel' });
  }
};

exports.createChannelPost = async (req, res) => {
  try {
    await ensureSchema();
    const userId = req.user.id;
    const { channelId } = req.params;
    const { content, mediaUrl, mediaUrls, mediaMetadata, postType } = req.body || {};
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    if (!(await isOwnerOrAdmin(rows[0], userId, req.user.isAdmin))) {
      return res.status(403).json({ success: false, message: 'Only channel admin can post' });
    }
    const type = postType || (mediaUrl ? 'image' : 'text');
    if (!String(content || '').trim() && !mediaUrl && !(Array.isArray(mediaUrls) && mediaUrls.length)) {
      return res.status(400).json({ success: false, message: 'Write something to post' });
    }
    const postId = uuidv4();
    const ts = nowSec();
    const urlsJson = mediaUrls ? JSON.stringify(mediaUrls) : null;
    const metaJson = mediaMetadata
      ? (typeof mediaMetadata === 'string' ? mediaMetadata : JSON.stringify(mediaMetadata))
      : null;
    const insertAttempts = [
      {
        sql: `INSERT INTO channel_posts (id, channelId, authorId, content, mediaUrl, mediaUrls, mediaMetadata, postType, isPinned, publishedAt, viewCount, likeCount)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0)`,
        params: [postId, channelId, userId, content || '', mediaUrl || null, urlsJson, metaJson, type, ts],
      },
      {
        sql: `INSERT INTO channel_posts (id, channelId, authorId, content, mediaUrl, postType, isPinned, publishedAt, viewCount, likeCount)
              VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, 0)`,
        params: [postId, channelId, userId, content || '', mediaUrl || null, type, ts],
      },
      {
        sql: `INSERT INTO channel_posts (id, channelId, authorId, content, publishedAt)
              VALUES (?, ?, ?, ?, ?)`,
        params: [postId, channelId, userId, content || '', ts],
      },
    ];
    let inserted = false;
    let lastErr = null;
    for (const attempt of insertAttempts) {
      try {
        await pool.execute(attempt.sql, attempt.params);
        inserted = true;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!inserted) throw lastErr || new Error('Could not insert channel post');

    await pool.execute(
      'UPDATE channels SET postCount = postCount + 1, updatedAt = ? WHERE id = ?',
      [ts, channelId]
    );

    const post = {
      id: postId,
      channelId,
      content: content || '',
      mediaUrl: mediaUrl || null,
      mediaUrls: mediaUrls || null,
      mediaMetadata: mediaMetadata || null,
      postType: type,
      publishedAt: ts,
    };

    // Fan out live + push so followers get an app notification.
    try {
      const { emitToUser, sendExpoPush } = require('../../../socket/socketHandlers');
      const [subs] = await pool.execute(
        'SELECT userId FROM channel_subscribers WHERE channelId = ?',
        [channelId]
      );
      const payload = {
        channelId,
        channelName: rows[0].name,
        post,
        type: 'channel-post',
      };
      const preview = type === 'text'
        ? String(content || '').slice(0, 120)
        : ({
          image: '📷 Photo',
          video: '🎬 Video',
          audio: '🎤 Audio',
          document: '📄 Document',
          location: '📍 Location',
          contact: '👤 Contact',
          poll: '📊 Poll',
        }[type] || 'New update');
      (subs || []).forEach((s) => {
        if (String(s.userId) === String(userId)) return;
        const delivered = emitToUser(s.userId, 'channel-post', payload, { allowStale: true });
        if (!delivered) {
          sendExpoPush(s.userId, {
            title: rows[0].name || 'Channel',
            body: preview || 'New update',
            data: { type: 'channel-post', channelId },
            channelId: 'vymera-sys-msg-v5',
          });
        }
      });
    } catch (e) {}

    res.json({ success: true, post });
  } catch (error) {
    console.error('createChannelPost', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to create post' });
  }
};

exports.getChannelPosts = async (req, res) => {
  try {
    await ensureSchema();
    const { channelId } = req.params;
    const limit = Math.min(parseInt(req.query.limit, 10) || 40, 100);
    const [posts] = await pool.execute(
      // Newest-first fetch, then reverse to oldest→newest for chat-style UI.
      `SELECT * FROM channel_posts WHERE channelId = ? ORDER BY publishedAt DESC LIMIT ?`,
      [channelId, limit]
    );
    const chronological = [...(posts || [])].reverse();
    res.json({
      success: true,
      posts: chronological.map((p) => {
        let mediaUrls = null;
        let mediaMetadata = null;
        try { mediaUrls = p.mediaUrls ? JSON.parse(p.mediaUrls) : null; } catch (e) {}
        try { mediaMetadata = p.mediaMetadata ? JSON.parse(p.mediaMetadata) : null; } catch (e) {}
        return {
          id: p.id,
          channelId: p.channelId,
          content: p.content,
          mediaUrl: p.mediaUrl,
          mediaUrls,
          mediaMetadata,
          postType: p.postType || 'text',
          publishedAt: p.publishedAt,
          isPinned: !!p.isPinned,
        };
      }),
    });
  } catch (error) {
    console.error('getChannelPosts', error);
    res.status(500).json({ success: false, message: 'Failed to load posts' });
  }
};

exports.getInvite = async (req, res) => {
  try {
    await ensureSchema();
    const { channelId } = req.params;
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ? OR username = ?', [channelId, channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    const ch = publicChannel(rows[0]);
    res.json({
      success: true,
      inviteUrl: ch.inviteUrl,
      username: ch.username,
      name: ch.name,
      isVerified: ch.isVerified,
      subscriberCount: ch.subscriberCount,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to build invite link' });
  }
};

exports.joinByUsername = async (req, res) => {
  try {
    await ensureSchema();
    const handle = String(req.params.username || '').replace(/^@/, '');
    const [rows] = await pool.execute('SELECT * FROM channels WHERE username = ? OR id = ?', [handle, handle]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    req.params.channelId = rows[0].id;
    return exports.subscribeToChannel(req, res);
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to join channel' });
  }
};

/** Owner/admin only — WhatsApp followers never see the roster. */
exports.getChannelSubscribers = async (req, res) => {
  try {
    await ensureSchema();
    const { channelId } = req.params;
    const [rows] = await pool.execute('SELECT * FROM channels WHERE id = ?', [channelId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Channel not found' });
    if (!(await isOwnerOrAdmin(rows[0], req.user.id, req.user.isAdmin))) {
      return res.json({
        success: true,
        subscriberCount: Number(rows[0].subscriberCount || 0),
        subscribers: [],
        hidden: true,
      });
    }
    const [subs] = await pool.execute(
      `SELECT cs.userId, cs.subscribedAt FROM channel_subscribers cs WHERE cs.channelId = ? ORDER BY cs.subscribedAt DESC LIMIT 200`,
      [channelId]
    );
    const people = [];
    for (const s of subs || []) {
      const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [s.userId]);
      if (users[0]) people.push({ user: formatUser(users[0]), subscribedAt: s.subscribedAt });
    }
    res.json({
      success: true,
      subscriberCount: Number(rows[0].subscriberCount || 0),
      subscribers: people,
      hidden: false,
    });
  } catch (error) {
    console.error('getChannelSubscribers', error);
    res.status(500).json({ success: false, message: 'Failed to load subscribers' });
  }
};

exports.myChannels = async (req, res) => {
  try {
    await ensureSchema();
    const me = req.user.id;
    const [subs] = await pool.execute(
      `SELECT c.* FROM channel_subscribers s JOIN channels c ON c.id = s.channelId WHERE s.userId = ? ORDER BY c.isOfficial DESC, c.updatedAt DESC`,
      [me]
    );
    res.json({
      success: true,
      channels: (subs || []).map((r) => publicChannel(r, {
        joined: true,
        isOwner: String(r.ownerId) === String(me),
      })),
    });
  } catch (error) {
    console.error('myChannels', error);
    res.status(500).json({ success: false, message: 'Failed to load your channels' });
  }
};
