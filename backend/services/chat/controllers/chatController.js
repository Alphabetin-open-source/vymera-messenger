const pool = require('../../../shared/db/connection');
const { parseJson, stringifyJson, formatChat, formatMessage } = require('../../../shared/lib/helpers');
const { getOnlineSocketId, getLiveSocket, sendExpoPush, isViewingChat } = require('../../../socket/socketHandlers');
const matrixService = require('../services/matrixService');
const { claimDirectMessages, previewText, isEnvelope } = require('../../../shared/lib/messageRelay');

// Push a freshly-persisted message to live sockets (chat room + recipient).
// When the recipient is online the message is also marked "delivered"
// immediately and the sender is told — WhatsApp-style live double tick.
const notifyNewMessage = async (req, chatId, otherUserId, formattedMessage, senderId, liveRead = false) => {
  const io = req.app.get('io');
  if (!io) return;
  io.to(`chat:${chatId}`).emit('new-message', { chatId, message: formattedMessage });
  // allowStale: locked phones keep a socket but miss heartbeats briefly.
  const otherSocketId = getOnlineSocketId(otherUserId, { allowStale: true });
  if (liveRead) {
    const senderSocketId = getOnlineSocketId(senderId, { allowStale: true });
    if (senderSocketId) {
      io.to(senderSocketId).emit('messages-read', { chatId, userId: otherUserId });
    }
    return 'read';
  }
  if (!liveRead) {
    const senderName = formattedMessage.sender?.fullName || 'New message';
    const body = previewText(formattedMessage);
    sendExpoPush(otherUserId, {
      title: senderName,
      body,
      data: { type: 'new-message', chatId, messageId: formattedMessage._id || formattedMessage.id || '' },
      channelId: 'vymera-sys-msg-v5',
    });
    if (!otherSocketId) return 'sent';
  }
  if (otherSocketId) {
    io.to(otherSocketId).emit('new-message', { chatId, message: formattedMessage });
    // Mark delivered in the DB and tell the sender right away so their
    // single tick flips to a double tick without a refresh.
    try {
      await pool.execute('UPDATE messages SET status = ? WHERE id = ?', ['delivered', formattedMessage._id]);
      formattedMessage.status = 'delivered';
      const senderSocketId = getOnlineSocketId(senderId, { allowStale: true });
      if (senderSocketId) {
        io.to(senderSocketId).emit('message-delivered', {
          messageId: formattedMessage._id,
          chatId,
          status: 'delivered',
        });
      }
    } catch (e) {
      console.warn('delivered status update failed:', e.message);
    }
    return 'delivered';
  }
  return 'sent';
};

const getChatForUser = async (chatId, userId) => {
  const [chats] = await pool.execute(
    'SELECT * FROM chats WHERE id = ? AND (senderId = ? OR receiverId = ?)',
    [chatId, userId, userId]
  );
  return chats[0];
};

const updateUnreadCount = (unreadCountJson, userId, delta) => {
  const unread = parseJson(unreadCountJson, {});
  unread[userId] = Math.max(0, (unread[userId] || 0) + delta);
  return stringifyJson(unread);
};

exports.getChats = async (req, res) => {
  try {
    const [chats] = await pool.execute(
      'SELECT * FROM chats WHERE senderId = ? OR receiverId = ? ORDER BY COALESCE(lastMessageAt, createdAt) DESC',
      [req.user.id, req.user.id]
    );

    const formattedChats = [];
    for (const chat of chats) {
      const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.senderId]);
      const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.receiverId]);
      const [messages] = await pool.execute(
        'SELECT * FROM messages WHERE chatId = ? ORDER BY createdAt DESC LIMIT 1',
        [chat.id]
      );
      
      const sender = senders[0];
      const receiver = receivers[0];
      const lastMessage = messages[0];
      const pendingDelivery = !!(lastMessage && lastMessage.senderId !== req.user.id && lastMessage.content);
      
      if (lastMessage) {
        const [msgSenders] = await pool.execute('SELECT * FROM users WHERE id = ?', [lastMessage.senderId]);
        lastMessage.sender = msgSenders[0];
        // Keep messageType/status/sender so the list can show Photo / Missed
        // call / ticks. Strip only the ciphertext body — the phone already
        // has the plaintext from its local cache.
        lastMessage.content = null;
        lastMessage.mediaUrl = null;
        lastMessage.mediaMetadata = null;
      }

      formattedChats.push(formatChat({
        ...chat,
        pendingDelivery,
        sender,
        receiver,
        messages: lastMessage ? [lastMessage] : []
      }, req.user.id));
    }

    res.json({
      success: true,
      chats: formattedChats,
    });
  } catch (error) {
    console.error('Get chats error:', error);
    res.status(500).json({ success: false, message: 'Failed to get chats' });
  }
};

exports.createChat = async (req, res) => {
  try {
    const { userId } = req.body;

    if (!userId || userId === req.user.id) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }

    const [otherUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const otherUser = otherUsers[0];
    if (!otherUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const [existingChats] = await pool.execute(
      'SELECT * FROM chats WHERE (senderId = ? AND receiverId = ?) OR (senderId = ? AND receiverId = ?)',
      [req.user.id, userId, userId, req.user.id]
    );

    if (existingChats.length > 0) {
      const chat = existingChats[0];
      const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.senderId]);
      const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.receiverId]);
      const [messages] = await pool.execute('SELECT * FROM messages WHERE chatId = ? ORDER BY createdAt DESC LIMIT 1', [chat.id]);
      
      return res.json({ 
        success: true, 
        chat: formatChat({
          ...chat,
          sender: senders[0],
          receiver: receivers[0],
          messages: messages.length > 0 ? [messages[0]] : []
        }, req.user.id) 
      });
    }

    const chatId = require('uuid').v4();

    // Try to create Matrix room for E2EE
    let matrixRoomId = null;
    try {
      const matrixResult = await matrixService.createRoom(req.user, [otherUser]);
      matrixRoomId = matrixResult.matrixRoomId;
    } catch (matrixError) {
      console.error('Failed to create Matrix room, continuing without Matrix:', matrixError.message);
    }

    await pool.execute(
      'INSERT INTO chats (id, senderId, receiverId, unreadCount, matrixRoomId) VALUES (?, ?, ?, ?, ?)',
      [chatId, req.user.id, userId, stringifyJson({ [userId]: 0 }), matrixRoomId]
    );

    const [newChats] = await pool.execute('SELECT * FROM chats WHERE id = ?', [chatId]);
    const chat = newChats[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.senderId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.receiverId]);

    res.json({ 
      success: true, 
      chat: formatChat({
        ...chat,
        sender: senders[0],
        receiver: receivers[0]
      }, req.user.id) 
    });
  } catch (error) {
    console.error('Create chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to create chat' });
  }
};

exports.getChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const [chats] = await pool.execute(
      'SELECT * FROM chats WHERE id = ? AND (senderId = ? OR receiverId = ?)',
      [chatId, req.user.id, req.user.id]
    );
    const chat = chats[0];

    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.senderId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [chat.receiverId]);
    const pending = await claimDirectMessages(chatId, req.user.id);
    const messagesWithSenders = await Promise.all(
      pending.map(async (msg) => {
        const [msgSenders] = await pool.execute('SELECT * FROM users WHERE id = ?', [msg.senderId]);
        return { ...msg, sender: msgSenders[0] };
      })
    );

    res.json({ 
      success: true, 
      chat: formatChat({
        ...chat,
        sender: senders[0],
        receiver: receivers[0],
        messages: messagesWithSenders
      }, req.user.id) 
    });
  } catch (error) {
    console.error('Get chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to get chat' });
  }
};

exports.deleteChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const chat = await getChatForUser(chatId, req.user.id);

    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    await pool.execute('DELETE FROM chats WHERE id = ?', [chatId]);
    res.json({ success: true, message: 'Chat deleted successfully' });
  } catch (error) {
    console.error('Delete chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete chat' });
  }
};

exports.sendMessage = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { content, messageType, mediaUrl, mediaMetadata, replyTo, duration, forwardedFrom } = req.body;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const otherUserId = chat.senderId === req.user.id ? chat.receiverId : chat.senderId;
    const { eitherBlocked, receiptsEnabled } = require('../../../shared/lib/accountSafety');
    if (await eitherBlocked(req.user.id, otherUserId)) {
      return res.status(403).json({ success: false, message: 'You cannot message this user' });
    }

    const io = req.app.get('io');
    const viewing = isViewingChat(io, chatId, otherUserId);
    const liveRead = viewing && await receiptsEnabled(otherUserId);
    const messageId = require('uuid').v4();
    const sealed = isEnvelope(content);
    try {
      await pool.execute(
        'INSERT INTO messages (id, chatId, senderId, content, messageType, mediaUrl, mediaMetadata, replyTo, duration, status, forwardedFrom) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [messageId, chatId, req.user.id, content, messageType || 'text', sealed ? null : mediaUrl, sealed ? null : (mediaMetadata ? JSON.stringify(mediaMetadata) : null), replyTo || null, duration || null, liveRead ? 'read' : 'sent', forwardedFrom || null]
      );
    } catch (insertErr) {
      // Older DBs without forwardedFrom column.
      await pool.execute(
        'INSERT INTO messages (id, chatId, senderId, content, messageType, mediaUrl, mediaMetadata, replyTo, duration, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [messageId, chatId, req.user.id, content, messageType || 'text', sealed ? null : mediaUrl, sealed ? null : (mediaMetadata ? JSON.stringify(mediaMetadata) : null), replyTo || null, duration || null, liveRead ? 'read' : 'sent']
      );
    }

    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const message = messages[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [message.senderId]);
    message.sender = senders[0];

    const unreadMap = parseJson(chat.unreadCount, {});
    if (viewing) unreadMap[otherUserId] = 0;
    else unreadMap[otherUserId] = (unreadMap[otherUserId] || 0) + 1;
    const unreadSql = stringifyJson(unreadMap);
    await pool.execute(
      'UPDATE chats SET updatedAt = NOW(), lastMessageAt = NOW(), unreadCount = ? WHERE id = ?',
      [unreadSql, chatId]
    );

    const formattedMessage = formatMessage(message);
    const finalStatus = await notifyNewMessage(req, chatId, otherUserId, formattedMessage, req.user.id, liveRead);
    formattedMessage.status = finalStatus || formattedMessage.status;

    res.json({ success: true, message: formattedMessage });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ success: false, message: 'Failed to send message' });
  }
};

exports.getMessages = async (req, res) => {
  try {
    const { chatId } = req.params;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    // History stays on the server. Opening a chat must not delete it.
    const pending = await claimDirectMessages(chatId, req.user.id);
    try {
      const io = req.app.get('io');
      if (io) {
        pending.forEach((m) => {
          if (!m.freshlyDelivered) return;
          const senderSocketId = getOnlineSocketId(m.senderId, { allowStale: true });
          if (senderSocketId) {
            io.to(senderSocketId).emit('message-delivered', { messageId: m.id, chatId, status: 'delivered' });
          }
        });
      }
    } catch (e) {
      console.warn('delivery upgrade failed:', e.message);
    }

    const messagesWithSenders = await Promise.all(
      pending.map(async (msg) => {
        const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [msg.senderId]);
        return { ...msg, sender: senders[0] };
      })
    );

    res.json({
      success: true,
      messages: messagesWithSenders.map(formatMessage),
      hasMore: false,
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to get messages' });
  }
};

exports.editMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { content } = req.body;

    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const message = messages[0];
    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    if (message.senderId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to edit this message' });
    }
    if (message.status === 'read') {
      return res.status(403).json({ success: false, message: 'Seen messages cannot be edited' });
    }

    await pool.execute(
      'UPDATE messages SET content = ?, isEdited = true, editedAt = NOW() WHERE id = ?',
      [content, messageId]
    );

    const [updatedMessages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const updatedMessage = updatedMessages[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedMessage.senderId]);
    updatedMessage.sender = senders[0];

    const formatted = formatMessage(updatedMessage);
    const io = req.app.get('io');
    if (io && updatedMessage.chatId) {
      io.to(`chat:${updatedMessage.chatId}`).emit('message-updated', { chatId: updatedMessage.chatId, message: formatted });
    }

    res.json({ success: true, message: formatted });
  } catch (error) {
    console.error('Edit message error:', error);
    res.status(500).json({ success: false, message: 'Failed to edit message' });
  }
};

exports.deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;

    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const message = messages[0];
    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    if (message.senderId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this message' });
    }
    if (message.status === 'read') {
      return res.status(403).json({ success: false, message: 'Seen messages cannot be deleted' });
    }

    await pool.execute(
      'UPDATE messages SET isDeleted = true, content = ? WHERE id = ?',
      ['This message was deleted', messageId]
    );

    const io = req.app.get('io');
    if (io && message.chatId) {
      io.to(`chat:${message.chatId}`).emit('message-deleted', { chatId: message.chatId, messageId });
    }

    res.json({ success: true, message: 'Message deleted successfully' });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete message' });
  }
};

exports.replyToMessage = async (req, res) => {
  try {
    const { chatId, messageId } = req.params;
    const { content } = req.body;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const newMessageId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO messages (id, chatId, senderId, content, messageType, replyTo, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newMessageId, chatId, req.user.id, content, 'text', messageId, 'sent']
    );

    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [newMessageId]);
    const message = messages[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [message.senderId]);
    message.sender = senders[0];

    await pool.execute(
      'UPDATE chats SET updatedAt = NOW(), lastMessageAt = NOW() WHERE id = ?',
      [chatId]
    );

    res.json({ success: true, message: formatMessage(message) });
  } catch (error) {
    console.error('Reply to message error:', error);
    res.status(500).json({ success: false, message: 'Failed to reply to message' });
  }
};

exports.reactToMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;

    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const message = messages[0];
    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    const reactions = parseJson(message.reactions, []);
    const existingIndex = reactions.findIndex((r) => r.user === req.user.id);
    if (existingIndex >= 0) {
      reactions[existingIndex].emoji = emoji;
    } else {
      reactions.push({ user: req.user.id, emoji });
    }

    await pool.execute(
      'UPDATE messages SET reactions = ? WHERE id = ?',
      [JSON.stringify(reactions), messageId]
    );

    const [updatedMessages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const updatedMessage = updatedMessages[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedMessage.senderId]);
    updatedMessage.sender = senders[0];

    const formatted = formatMessage(updatedMessage);
    const io = req.app.get('io');
    if (io && updatedMessage.chatId) {
      io.to(`chat:${updatedMessage.chatId}`).emit('message-updated', { chatId: updatedMessage.chatId, message: formatted });
    }

    res.json({ success: true, message: formatted });
  } catch (error) {
    console.error('React to message error:', error);
    res.status(500).json({ success: false, message: 'Failed to react to message' });
  }
};

exports.forwardMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { targetChatId } = req.body;

    const [originalMessages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const originalMessage = originalMessages[0];
    if (!originalMessage) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    const targetChat = await getChatForUser(targetChatId, req.user.id);
    if (!targetChat) {
      return res.status(404).json({ success: false, message: 'Target chat not found' });
    }

    const forwardedMessageId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO messages (id, chatId, senderId, content, messageType, mediaUrl, mediaMetadata, status, forwardedFrom) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [forwardedMessageId, targetChatId, req.user.id, originalMessage.content, originalMessage.messageType, originalMessage.mediaUrl, originalMessage.mediaMetadata, 'sent', messageId]
    );

    const [forwardedMessages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [forwardedMessageId]);
    const forwardedMessage = forwardedMessages[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [forwardedMessage.senderId]);
    forwardedMessage.sender = senders[0];

    const otherUserId = targetChat.senderId === req.user.id ? targetChat.receiverId : targetChat.senderId;
    const io = req.app.get('io');
    const liveRead = isViewingChat(io, targetChatId, otherUserId);
    if (liveRead) {
      await pool.execute('UPDATE messages SET status = ? WHERE id = ?', ['read', forwardedMessage.id]);
      forwardedMessage.status = 'read';
    }
    await pool.execute(
      'UPDATE chats SET updatedAt = NOW(), lastMessageAt = NOW(), unreadCount = ? WHERE id = ?',
      [liveRead ? stringifyJson(parseJson(targetChat.unreadCount, {})) : updateUnreadCount(targetChat.unreadCount, otherUserId, 1), targetChatId]
    );

    const formatted = formatMessage(forwardedMessage);
    await notifyNewMessage(req, targetChatId, otherUserId, formatted, req.user.id, liveRead);

    res.json({ success: true, message: formatted });
  } catch (error) {
    console.error('Forward message error:', error);
    res.status(500).json({ success: false, message: 'Failed to forward message' });
  }
};

const ensureMemberPrefsColumn = async () => {
  try { await pool.execute('ALTER TABLE chats ADD COLUMN memberPrefs TEXT'); } catch (e) {}
};

const patchMemberPrefs = async (chat, userId, patch) => {
  await ensureMemberPrefsColumn();
  const prefs = parseJson(chat.memberPrefs, {});
  const mine = { ...(prefs[userId] || {}) };
  Object.assign(mine, patch);
  prefs[userId] = mine;
  await pool.execute('UPDATE chats SET memberPrefs = ? WHERE id = ?', [stringifyJson(prefs), chat.id]);
  return mine;
};

exports.pinChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { isPinned } = req.body;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const mine = await patchMemberPrefs(chat, req.user.id, { isPinned: !!isPinned });
    res.json({ success: true, message: 'Chat pin status updated', isPinned: !!mine.isPinned });
  } catch (error) {
    console.error('Pin chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to pin chat' });
  }
};

exports.archiveChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { isArchived } = req.body;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const mine = await patchMemberPrefs(chat, req.user.id, { isArchived: !!isArchived });
    res.json({ success: true, message: 'Chat archive status updated', isArchived: !!mine.isArchived });
  } catch (error) {
    console.error('Archive chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to archive chat' });
  }
};

exports.favoriteChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { isFavorite } = req.body;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const mine = await patchMemberPrefs(chat, req.user.id, { isFavorite: !!isFavorite });
    res.json({ success: true, message: 'Chat favorite status updated', isFavorite: !!mine.isFavorite });
  } catch (error) {
    console.error('Favorite chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to favorite chat' });
  }
};

const ensureChatPrivacyColumns = async () => {
  try { await pool.execute('ALTER TABLE chats ADD COLUMN autoDeleteDays INTEGER DEFAULT 0'); } catch (e) {}
};

exports.setAutoDelete = async (req, res) => {
  try {
    await ensureChatPrivacyColumns();
    const { chatId } = req.params;
    const days = Math.max(0, parseInt(req.body?.days, 10) || 0);
    const allowed = [0, 7, 30, 90];
    if (!allowed.includes(days)) {
      return res.status(400).json({ success: false, message: 'Use 0, 7, 30 or 90 days' });
    }
    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }
    await pool.execute('UPDATE chats SET autoDeleteDays = ? WHERE id = ?', [days, chatId]);
    if (days > 0) {
      await pool.execute(
        `DELETE FROM messages WHERE chatId = ? AND createdAt < datetime('now', ?)`,
        [chatId, `-${days} days`]
      );
    }
    res.json({ success: true, autoDeleteDays: days });
  } catch (error) {
    console.error('Set auto-delete error:', error);
    res.status(500).json({ success: false, message: 'Failed to set auto-delete' });
  }
};

exports.clearChatMessages = async (req, res) => {
  try {
    const { chatId } = req.params;
    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }
    await pool.execute('DELETE FROM messages WHERE chatId = ?', [chatId]);
    await pool.execute(
      'UPDATE chats SET unreadCount = ?, lastMessageAt = NULL, updatedAt = NOW() WHERE id = ?',
      [stringifyJson({}), chatId]
    );
    const io = req.app.get('io');
    if (io) {
      io.to(`chat:${chatId}`).emit('chat-cleared', { chatId });
    }
    res.json({ success: true, message: 'Chat cleared' });
  } catch (error) {
    console.error('Clear chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to clear chat' });
  }
};

exports.muteChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { isMuted, mutedUntil } = req.body;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const mine = await patchMemberPrefs(chat, req.user.id, {
      isMuted: !!isMuted,
      mutedUntil: isMuted && mutedUntil ? mutedUntil : null,
    });
    res.json({
      success: true,
      message: 'Chat mute status updated',
      isMuted: !!mine.isMuted,
      mutedUntil: mine.mutedUntil || null,
    });
  } catch (error) {
    console.error('Mute chat error:', error);
    res.status(500).json({ success: false, message: 'Failed to mute chat' });
  }
};

exports.markAsRead = async (req, res) => {
  try {
    const { chatId } = req.params;

    const chat = await getChatForUser(chatId, req.user.id);
    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const { receiptsEnabled } = require('../../../shared/lib/accountSafety');
    const canBlueTick = await receiptsEnabled(req.user.id);
    // Clear unread always; only upgrade sender ticks to read when receipts on.
    if (canBlueTick) {
      await pool.execute(
        'UPDATE messages SET status = ? WHERE chatId = ? AND senderId != ?',
        ['read', chatId, req.user.id]
      );
    } else {
      await pool.execute(
        `UPDATE messages SET status = ? WHERE chatId = ? AND senderId != ? AND (status = ? OR status IS NULL OR status = '')`,
        ['delivered', chatId, req.user.id, 'sent']
      );
    }

    const unread = parseJson(chat.unreadCount, {});
    unread[req.user.id] = 0;

    await pool.execute(
      'UPDATE chats SET unreadCount = ? WHERE id = ?',
      [stringifyJson(unread), chatId]
    );

    // Tell the sender live that their messages were seen (blue tick).
    const io = req.app.get('io');
    const otherUserId = chat.senderId === req.user.id ? chat.receiverId : chat.senderId;
    if (canBlueTick) {
      const otherSocketId = io && getOnlineSocketId(otherUserId, { allowStale: true });
      if (otherSocketId) {
        io.to(otherSocketId).emit('messages-read', { chatId, userId: req.user.id });
      }
    }

    res.json({ success: true, message: 'Messages marked as read' });
  } catch (error) {
    console.error('Mark as read error:', error);
    res.status(500).json({ success: false, message: 'Failed to mark as read' });
  }
};

exports.starMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { isStarred } = req.body;

    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const message = messages[0];
    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    await pool.execute('UPDATE messages SET isStarred = ? WHERE id = ?', [!!isStarred, messageId]);

    res.json({ success: true, message: 'Message star status updated' });
  } catch (error) {
    console.error('Star message error:', error);
    res.status(500).json({ success: false, message: 'Failed to star message' });
  }
};

exports.getStarredMessages = async (req, res) => {
  try {
    // Starred messages the user sent or received. A single isStarred flag
    // lives on the message row, so filtering only by senderId hid stars
    // the user placed on incoming messages.
    const [messages] = await pool.execute(
      `SELECT m.* FROM messages m
       INNER JOIN chats c ON c.id = m.chatId
       WHERE (m.isStarred = 1 OR m.isStarred = 'true')
         AND IFNULL(m.isDeleted, 0) = 0
         AND (c.senderId = ? OR c.receiverId = ?)
       ORDER BY m.createdAt DESC`,
      [req.user.id, req.user.id]
    );

    const messagesWithSenders = await Promise.all(
      messages.map(async (msg) => {
        const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [msg.senderId]);
        return { ...msg, sender: senders[0] };
      })
    );

    res.json({ success: true, messages: messagesWithSenders.map(formatMessage) });
  } catch (error) {
    console.error('Get starred messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to get starred messages' });
  }
};

exports.setTypingStatus = async (req, res) => {
  res.json({ success: true, message: 'Typing status updated' });
};
