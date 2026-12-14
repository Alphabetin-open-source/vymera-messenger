const pool = require('../db/connection');
const { isEnvelope, takeBox } = require('./e2eeBox');

let ready = null;

const ensurePrivacySchema = () => {
  if (!ready) {
    ready = (async () => {
      const statements = [
        'ALTER TABLE users ADD COLUMN e2eePublicKey TEXT',
        'ALTER TABLE users ADD COLUMN tokenEpoch INTEGER DEFAULT 0',
      ];
      for (const sql of statements) {
        try {
          await pool.execute(sql);
        } catch (e) {
          if (!/duplicate column|already exists/i.test(String(e.message || ''))) {
            console.warn('Privacy schema:', e.message);
          }
        }
      }
      // DO NOT wipe plaintext message bodies on every boot — that caused
      // "messages disappear" after restarts (call logs, fallback plaintext,
      // undelivered rows). Delete-on-delivery still happens in claimRows /
      // message-ack only after the recipient device has the payload.
      })();
  }
  return ready;
};

async function claimRows(rows, userId, table) {
  const claimed = [];
  const isGroup = table === 'group_messages';
  for (const row of rows) {
    // Keep the row on the server. Wiping content after the first open
    // made chats vanish when the phone had not saved them yet.
    let content = row.content;
    if (isEnvelope(row.content)) {
      const { mine } = takeBox(row.content, userId);
      if (mine) content = mine;
    }
    if (!content && !row.mediaUrl) continue;
    const fresh = !isGroup && row.senderId !== userId && row.status === 'sent';
    const status = fresh ? 'delivered' : (row.status || 'delivered');
    if (fresh) {
      await pool.execute('UPDATE messages SET status = ? WHERE id = ?', ['delivered', row.id]);
    }
    claimed.push({
      ...row,
      content,
      mediaUrl: row.mediaUrl || null,
      mediaMetadata: row.mediaMetadata || null,
      status,
      freshlyDelivered: fresh,
    });
  }
  return claimed;
}

async function claimDirectMessages(chatId, userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM messages
     WHERE chatId = ? AND content IS NOT NULL AND content != ''
       AND IFNULL(isDeleted, 0) = 0
     ORDER BY createdAt DESC
     LIMIT 400`,
    [chatId]
  );
  rows.reverse();
  return claimRows(rows, userId, 'messages');
}

async function claimGroupMessages(groupId, userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM group_messages
     WHERE groupId = ? AND senderId != ? AND content IS NOT NULL AND content != ''
       AND IFNULL(isDeleted, 0) = 0
     ORDER BY createdAt ASC`,
    [groupId, userId]
  );
  return claimRows(rows, userId, 'group_messages');
}

async function ackMessage(messageId, userId) {
  const [rows] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
  const row = rows[0];
  if (!row || row.senderId === userId) return;
  // Do not strip the envelope here. A locked phone can ack from a
  // socket and then be killed before the message is saved. The body
  // stays until the phone actually pulls it in getMessages.
  const status = row.status === 'sent' ? 'delivered' : (row.status || 'delivered');
  if (row.status === 'sent') {
    await pool.execute('UPDATE messages SET status = ? WHERE id = ?', ['delivered', messageId]);
  }
  return {
    senderId: row.senderId,
    chatId: row.chatId,
    messageId,
    status: status === 'read' ? 'read' : 'delivered',
  };
}

async function ackGroupMessage(messageId, userId) {
  const [rows] = await pool.execute('SELECT * FROM group_messages WHERE id = ?', [messageId]);
  const row = rows[0];
  if (!row || row.senderId === userId) return;
  // Leave the row intact. Peeling a box on ack deleted the post for the
  // next time this phone (or another member) opened the group.
}

function previewText(message) {
  switch (message && message.messageType) {
    case 'image': return '📷 Photo';
    case 'video': return '🎬 Video';
    case 'audio': return '🎤 Voice message';
    case 'document': return '📄 Document';
    case 'location': return '📍 Location';
    case 'contact': {
      try {
        const raw = message.content;
        const c = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return c?.name ? `👤 ${c.name}` : '👤 Contact';
      } catch (e) {
        return '👤 Contact';
      }
    }
    case 'poll': return '📊 Poll';
    case 'view_once': return '👁 View once';
    case 'call': return '📞 Call';
    default: {
      const raw = message && message.content;
      if (!raw || typeof raw !== 'string') return 'New message';
      if (isEnvelope(raw)) return 'New message';
      return raw.slice(0, 120);
    }
  }
}

async function wipeDeviceHistory(userId) {
  const [chats] = await pool.execute(
    'SELECT id FROM chats WHERE senderId = ? OR receiverId = ?',
    [userId, userId]
  );
  for (const chat of chats) {
    await pool.execute(
      `UPDATE messages SET content = '', mediaUrl = NULL, mediaMetadata = NULL
       WHERE chatId = ? AND senderId != ?`,
      [chat.id, userId]
    );
    await pool.execute(
      `UPDATE messages SET content = '', mediaUrl = NULL, mediaMetadata = NULL
       WHERE chatId = ? AND senderId = ? AND status IN ('delivered', 'read')`,
      [chat.id, userId]
    );
  }
  try {
    const [groups] = await pool.execute('SELECT id, members FROM groups');
    for (const group of groups) {
      const members = (() => { try { return JSON.parse(group.members || '[]'); } catch (e) { return []; } })();
      if (!members.includes(userId)) continue;
      const [rows] = await pool.execute(
        'SELECT id, content FROM group_messages WHERE groupId = ? AND content IS NOT NULL',
        [group.id]
      );
      for (const row of rows) {
        if (!isEnvelope(row.content)) continue;
        const { rest } = takeBox(row.content, userId);
        // Keep media attachments when peeling a logout box.
        await pool.execute(
          'UPDATE group_messages SET content = ? WHERE id = ?',
          [rest || '', row.id]
        );
      }
    }
  } catch (e) {
    console.warn('Group wipe on logout:', e.message);
  }
}

module.exports = {
  ensurePrivacySchema,
  claimDirectMessages,
  claimGroupMessages,
  ackMessage,
  ackGroupMessage,
  previewText,
  wipeDeviceHistory,
  isEnvelope,
};
