const jwt = require('jsonwebtoken');
const pool = require('../shared/db/connection');
const {
  getJwtSecret,
  parseJson,
  stringifyJson,
  formatMessage,
} = require('../shared/lib/helpers');

const typingUsers = new Map();
let ioRef = null;

const {
  STALE_MS,
  setIo,
  addOnline,
  removeOnline,
  getLiveSocket,
  getLiveSockets,
  emitToUser,
  emitToDevice,
  dropOnline,
} = require('../shared/lib/onlinePresence');

const verifySocketToken = (token) => {
  try {
    return jwt.verify(token, getJwtSecret());
  } catch {
    return null;
  }
};

const getContactUserIds = async (userId) => {
  const [chats] = await pool.execute(
    'SELECT senderId, receiverId FROM chats WHERE senderId = ? OR receiverId = ?',
    [userId, userId]
  );

  const contactIds = new Set();
  chats.forEach((chat) => {
    if (chat.senderId !== userId) contactIds.add(chat.senderId);
    if (chat.receiverId !== userId) contactIds.add(chat.receiverId);
  });
  return contactIds;
};

const notifyContacts = (io, userId, event, data) => {
  Promise.all([
    getContactUserIds(userId),
    pool.execute('SELECT lastSeenPrivacy FROM users WHERE id = ?', [userId]).catch(() => [[]]),
  ]).then(([contactIds, privacyRows]) => {
    const hidePresence = privacyRows?.[0]?.[0]?.lastSeenPrivacy === 'nobody';
    contactIds.forEach((contactId) => {
      if (hidePresence && (event === 'user-online' || event === 'user-offline')) {
        emitToUser(contactId, 'user-offline', { userId, lastSeen: null, hidden: true });
        return;
      }
      emitToUser(contactId, event, data);
    });
  }).catch(() => {});
};

// High-priority push + alert-queue fallback so a locked / killed phone
// still rings. Local socket events alone never reach a dead process.
const sendExpoPush = async (userId, payload) => {
  try {
    const { sendPush } = require('../services/notify/services/pushService');
    await sendPush(userId, payload);
  } catch (e) {
    console.warn('sendExpoPush failed:', e.message);
  }
};

exports.setupSocketHandlers = (io) => {
  ioRef = io;
  setIo(io);
  io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('authenticate', async ({ userId, token }) => {
      try {
        const decoded = verifySocketToken(token);
        if (!decoded || decoded.id !== userId) {
          return socket.emit('authenticated', { success: false, message: 'Authentication failed' });
        }

        const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
        const user = users[0];
        if (!user || user.isBlocked || user.isSuspended) {
          return socket.emit('authenticated', { success: false, message: 'Account not available' });
        }

        const epoch = Number(user.tokenEpoch || 0);
        if (epoch > 0 && Number(decoded.epoch || 0) !== epoch) {
          return socket.emit('authenticated', { success: false, message: 'This device was logged out' });
        }

        if (decoded.deviceId) {
          const [devices] = await pool.execute(
            'SELECT id FROM devices WHERE userId = ? AND deviceId = ?',
            [userId, decoded.deviceId]
          );
          if (!devices.length) {
            return socket.emit('authenticated', { success: false, message: 'This device was logged out' });
          }
        }

        // Multi-device: phone + web stay online together (WhatsApp-style).
        addOnline(userId, socket.id);
        socket.userId = userId;
        socket.deviceId = decoded.deviceId || null;
        socket.lastBeat = Date.now();
        socket.foreground = false;

        socket.emit('authenticated', { success: true });
      } catch (error) {
        console.error('Authentication error:', error);
        socket.emit('authenticated', { success: false, message: 'Authentication failed' });
      }
    });

    socket.on('heartbeat', () => {
      if (socket.userId) socket.lastBeat = Date.now();
    });

    socket.on('presence', async ({ active }) => {
      if (!socket.userId) return;
      const online = !!active;
      socket.foreground = online;
      socket.lastBeat = Date.now();
      try {
        await pool.execute(
          'UPDATE users SET isOnline = ?, lastSeen = NOW() WHERE id = ?',
          [online ? 1 : 0, socket.userId]
        );
        const [rows] = await pool.execute('SELECT lastSeen FROM users WHERE id = ?', [socket.userId]);
        notifyContacts(io, socket.userId, online ? 'user-online' : 'user-offline', {
          userId: socket.userId,
          lastSeen: rows[0]?.lastSeen || new Date().toISOString(),
        });
      } catch (e) {
        console.warn('presence update failed:', e.message);
      }
    });

    socket.on('join-chat', async ({ chatId }) => {
      // Auth + membership gate: without these any socket could join a
      // chat room and eavesdrop on every message it receives.
      if (!socket.userId) return;
      try {
        const [chats] = await pool.execute(
          'SELECT id FROM chats WHERE id = ? AND (senderId = ? OR receiverId = ?)',
          [chatId, socket.userId, socket.userId]
        );
        if (chats.length) socket.join(`chat:${chatId}`);
      } catch (e) {}
    });

    socket.on('leave-chat', ({ chatId }) => {
      socket.leave(`chat:${chatId}`);
    });

    socket.on('message-ack', async ({ messageId }) => {
      if (!socket.userId || !messageId) return;
      try {
        const { ackMessage } = require('../shared/lib/messageRelay');
        const acked = await ackMessage(messageId, socket.userId);
        if (acked?.senderId && acked.status === 'delivered') {
          emitToUser(acked.senderId, 'message-delivered', {
            messageId: acked.messageId,
            chatId: acked.chatId,
            status: 'delivered',
          }, { allowStale: true });
        }
      } catch (e) {}
    });

    socket.on('group-message-ack', async ({ messageId }) => {
      if (!socket.userId || !messageId) return;
      try {
        const { ackGroupMessage } = require('../shared/lib/messageRelay');
        await ackGroupMessage(messageId, socket.userId);
      } catch (e) {}
    });

    socket.on('send-message', async (data) => {
      try {
        const { chatId, content, messageType, mediaUrl, replyTo } = data;

        const [chats] = await pool.execute(
          'SELECT * FROM chats WHERE id = ? AND (senderId = ? OR receiverId = ?)',
          [chatId, socket.userId, socket.userId]
        );
        const chat = chats[0];

        if (!chat) return;

        const otherUserId = chat.senderId === socket.userId ? chat.receiverId : chat.senderId;
        const { eitherBlocked } = require('../shared/lib/accountSafety');
        if (await eitherBlocked(socket.userId, otherUserId)) return;

        const messageId = require('uuid').v4();
        await pool.execute(
          'INSERT INTO messages (id, chatId, senderId, content, messageType, mediaUrl, replyTo, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [messageId, chatId, socket.userId, content, messageType || 'text', mediaUrl, replyTo, 'sent']
        );

        const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
        const message = messages[0];
        const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [message.senderId]);
        message.sender = senders[0];

        const peerSocks = getLiveSockets(otherUserId);
        const room = io.sockets?.adapter?.rooms?.get(`chat:${chatId}`);
        const viewing = peerSocks.some((s) => room && room.has(s.id));

        const unread = parseJson(chat.unreadCount, {});
        if (!viewing) unread[otherUserId] = (unread[otherUserId] || 0) + 1;

        await pool.execute(
          'UPDATE chats SET updatedAt = NOW(), lastMessageAt = NOW(), unreadCount = ? WHERE id = ?',
          [stringifyJson(unread), chatId]
        );

        let allowRead = viewing;
        if (viewing) {
          const { receiptsEnabled } = require('../shared/lib/accountSafety');
          allowRead = await receiptsEnabled(otherUserId);
          if (allowRead) {
            await pool.execute('UPDATE messages SET status = ? WHERE id = ?', ['read', messageId]);
            message.status = 'read';
          }
        }

        const formattedMessage = formatMessage(message);
        io.to(`chat:${chatId}`).emit('new-message', { chatId, message: formattedMessage });
        socket.emit('new-message', { chatId, message: formattedMessage });

        if (peerSocks.length && !viewing) {
          emitToUser(otherUserId, 'new-message', { chatId, message: formattedMessage });
          await pool.execute('UPDATE messages SET status = ? WHERE id = ?', ['delivered', messageId]);
          io.to(socket.id).emit('message-delivered', { messageId, status: 'delivered' });
        }
        // App closed or screen off: the socket cannot paint a notification.
        // Queue one immediately so the phone shows it without waiting for
        // the socket to time out.
        if (!viewing) {
          const kind = messageType || 'text';
          let body = 'New message';
          if (kind === 'image') body = '📷 Photo';
          else if (kind === 'video') body = '🎬 Video';
          else if (kind === 'audio') body = '🎤 Voice message';
          else if (kind === 'document') body = '📄 Document';
          else if (kind === 'location') body = '📍 Location';
          else if (kind === 'contact') {
            try {
              const c = typeof content === 'string' ? JSON.parse(content) : content;
              body = c?.name ? `👤 ${c.name}` : '👤 Contact';
            } catch (e) { body = '👤 Contact'; }
          } else if (kind === 'poll') body = '📊 Poll';
          else if (kind === 'view_once') body = '👁 View once';
          else if (kind === 'text') body = String(content || '').slice(0, 140) || 'New message';
          else body = String(content || '').slice(0, 140) || 'New message';
          // Never push raw JSON / ciphertext as the notification body.
          if (/^\s*\{/.test(body) || body.includes('"ciphertext"')) body = 'New message';
          sendExpoPush(otherUserId, {
            title: senders[0]?.fullName || 'New message',
            body,
            data: { type: 'new-message', chatId, messageId: messageId || '' },
            channelId: 'vymera-sys-msg-v5',
          });
        }
        if (viewing && allowRead) {
          io.to(socket.id).emit('messages-read', { chatId, userId: otherUserId });
        }
      } catch (error) {
        console.error('Send message error:', error);
      }
    });

    // Live location sharing: the sender streams position updates which
    // are persisted into the message's mediaMetadata and relayed to the
    // other participant so their map preview moves in real time.
    socket.on('live-location-update', async (data) => {
      try {
        const { messageId, chatId, latitude, longitude, liveUntil } = data;
        if (!messageId || typeof latitude !== 'number' || typeof longitude !== 'number') return;

        const [messages] = await pool.execute(
          'SELECT * FROM messages WHERE id = ? AND senderId = ?',
          [messageId, socket.userId]
        );
        const message = messages[0];
        if (!message || message.messageType !== 'location') return;

        const meta = parseJson(message.mediaMetadata, {});
        meta.latitude = latitude;
        meta.longitude = longitude;
        meta.live = true;
        if (liveUntil) meta.liveUntil = liveUntil;
        await pool.execute(
          'UPDATE messages SET mediaMetadata = ? WHERE id = ?',
          [stringifyJson(meta), messageId]
        );

        const payload = {
          messageId,
          chatId: chatId || message.chatId,
          latitude,
          longitude,
          liveUntil: meta.liveUntil,
        };
        if (message.chatId) {
          io.to(`chat:${message.chatId}`).emit('location-update', payload);
        }
        const [chats] = await pool.execute('SELECT * FROM chats WHERE id = ?', [message.chatId]);
        const chat = chats[0];
        if (chat) {
          const otherUserId = chat.senderId === socket.userId ? chat.receiverId : chat.senderId;
          emitToUser(otherUserId, 'location-update', payload);
        }
      } catch (error) {
        console.error('Live location update error:', error);
      }
    });

    socket.on('typing', async ({ chatId, isTyping }) => {
      try {
        const [chats] = await pool.execute(
          'SELECT * FROM chats WHERE id = ? AND (senderId = ? OR receiverId = ?)',
          [chatId, socket.userId, socket.userId]
        );
        const chat = chats[0];
        if (!chat) return;

        const otherUserId = chat.senderId === socket.userId ? chat.receiverId : chat.senderId;
        emitToUser(otherUserId, 'user-typing', {
          chatId,
          userId: socket.userId,
          isTyping,
        });
      } catch (error) {
        console.error('Typing error:', error);
      }
    });

    socket.on('mark-read', async ({ chatId }) => {
      try {
        const [chats] = await pool.execute(
          'SELECT * FROM chats WHERE id = ? AND (senderId = ? OR receiverId = ?)',
          [chatId, socket.userId, socket.userId]
        );
        const chat = chats[0];
        if (!chat) return;

        const { receiptsEnabled } = require('../shared/lib/accountSafety');
        const allowRead = await receiptsEnabled(socket.userId);
        await pool.execute(
          'UPDATE messages SET status = ? WHERE chatId = ? AND senderId != ?',
          [allowRead ? 'read' : 'delivered', chatId, socket.userId]
        );

        const unread = parseJson(chat.unreadCount, {});
        unread[socket.userId] = 0;

        await pool.execute('UPDATE chats SET unreadCount = ? WHERE id = ?', [stringifyJson(unread), chatId]);

        const otherUserId = chat.senderId === socket.userId ? chat.receiverId : chat.senderId;
        try {
          const { dropConversationAlerts } = require('../shared/lib/alertQueue');
          await dropConversationAlerts(socket.userId, { chatId });
        } catch (e) {}
        if (allowRead) {
          emitToUser(otherUserId, 'messages-read', { chatId, userId: socket.userId });
        }
      } catch (error) {
        console.error('Mark read error:', error);
      }
    });

    socket.on('alerts-seen', async ({ chatId, groupId, channelId, messageId }) => {
      if (!socket.userId) return;
      try {
        const { dropConversationAlerts } = require('../shared/lib/alertQueue');
        await dropConversationAlerts(socket.userId, { chatId, groupId, channelId, messageId });
      } catch (e) {}
    });

    socket.on('join-group', async ({ groupId }) => {
      if (!socket.userId) return;
      try {
        const [groups] = await pool.execute('SELECT members FROM groups WHERE id = ?', [groupId]);
        const members = parseJson(groups[0]?.members, []);
        if (members.includes(socket.userId)) socket.join(`group:${groupId}`);
      } catch (e) {}
    });

    socket.on('send-group-message', async (data) => {
      try {
        const { groupId, content, messageType, mediaUrl, mentions } = data;

        const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
        const group = groups[0];
        if (!group) return;

        const members = parseJson(group.members, []);
        if (!members.includes(socket.userId)) return;

        const messageId = require('uuid').v4();
        await pool.execute(
          'INSERT INTO group_messages (id, groupId, senderId, content, messageType, mediaUrl, mentions) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [messageId, groupId, socket.userId, content, messageType || 'text', mediaUrl, mentions ? JSON.stringify(mentions) : '[]']
        );

        const [messages] = await pool.execute('SELECT * FROM group_messages WHERE id = ?', [messageId]);
        const message = messages[0];
        const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [message.senderId]);
        message.sender = senders[0];

        await pool.execute('UPDATE groups SET updatedAt = NOW(), lastMessageAt = NOW() WHERE id = ?', [groupId]);

        const formattedMessage = formatMessage(message);
        io.to(`group:${groupId}`).emit('new-group-message', { groupId, message: formattedMessage });
        socket.emit('new-group-message', { groupId, message: formattedMessage });
        members.forEach((uid) => {
          if (uid === socket.userId) return;
          emitToUser(uid, 'new-group-message', { groupId, message: formattedMessage });
        });
      } catch (error) {
        console.error('Send group message error:', error);
      }
    });

    socket.on('initiate-call', async (data) => {
      try {
        const { userId, callType, callId } = data;
        const callees = getLiveSockets(userId, { allowStale: true });

        let callerName = null;
        let callerAvatar = null;
        try {
          const [callers] = await pool.execute(
            'SELECT fullName, profilePicture FROM users WHERE id = ?',
            [socket.userId]
          );
          callerName = callers[0]?.fullName || null;
          callerAvatar = callers[0]?.profilePicture || null;
        } catch (e) {
          // non-fatal: call notification still goes out without caller details
        }

        if (callId) socket.join(`call:${callId}`);
        socket.emit('call-progress', { callId, delivered: callees.length > 0 });
        const invitedAt = Date.now();
        const invite = {
          callerId: socket.userId,
          callerName,
          callerAvatar,
          callType,
          callId,
          createdAt: invitedAt,
        };
        // Fan out to every device (phone + web) — WhatsApp multi-device style.
        callees.forEach((sock) => {
          if (callId) {
            try { sock.join(`call:${callId}`); } catch (e) {}
          }
          sock.emit('incoming-call', invite);
        });
        // Always queue the ring. A locked phone can still look "in the app"
        // for a few seconds, and that was dropping the lock-screen call.
        sendExpoPush(userId, {
          title: callerName || 'Incoming call',
          body: callType === 'video' ? 'Incoming video call' : 'Incoming voice call',
          data: {
            type: 'incoming-call',
            callerId: socket.userId,
            callType,
            callId,
            callerName: callerName || '',
            createdAt: String(invitedAt),
          },
          channelId: 'vymera-sys-call-v1',
        });
      } catch (error) {
        console.error('Initiate call error:', error);
      }
    });

    const relayToPeer = (userId, callId, event, payload) => {
      if (callId) socket.join(`call:${callId}`);
      const lives = getLiveSockets(userId, { allowStale: true });
      lives.forEach((live) => {
        if (callId) {
          try { live.join(`call:${callId}`); } catch (e) {}
        }
        if (live.id !== socket.id) live.emit(event, payload);
      });
      if (callId) {
        socket.to(`call:${callId}`).emit(event, payload);
      }
    };

    // Re-join call room after reconnect (rooms are bound to socket id).
    socket.on('join-call', ({ callId }) => {
      if (callId) socket.join(`call:${callId}`);
    });

    socket.on('call-ringing', ({ callId, userId }) => {
      relayToPeer(userId, callId, 'call-ringing', { callId });
    });

    socket.on('answer-call', async ({ callId, userId }) => {
      let targetId = userId;
      try {
        const [calls] = await pool.execute('SELECT callerId FROM calls WHERE id = ?', [callId]);
        if (calls[0]?.callerId) targetId = calls[0].callerId;
      } catch (e) {}
      relayToPeer(targetId, callId, 'call-answered', { callId });
    });

    socket.on('reject-call', async ({ callId, userId, reason }) => {
      emitToUser(userId, 'call-rejected', { callId, reason }, { allowStale: true });
      if (callId) io.to(`call:${callId}`).emit('call-rejected', { callId, reason });
      if (callId) {
        try {
          const { dropCallAlerts } = require('../shared/lib/alertQueue');
          await dropCallAlerts(userId, callId);
          await dropCallAlerts(socket.userId, callId);
          const [calls] = await pool.execute('SELECT callerId, receiverId FROM calls WHERE id = ?', [callId]);
          const row = calls[0];
          if (row?.callerId) await dropCallAlerts(row.callerId, callId);
          if (row?.receiverId) await dropCallAlerts(row.receiverId, callId);
        } catch (e) {}
      }
    });

    socket.on('end-call', async ({ callId, userId }) => {
      let call = null;
      try {
        if (callId) {
          const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
          call = calls[0] || null;
          if (call && !['ended', 'missed', 'rejected'].includes(String(call.status || ''))) {
            const next = call.startedAt ? 'ended' : 'missed';
            await pool.execute(
              "UPDATE calls SET status = ?, endedAt = datetime('now') WHERE id = ?",
              [next, callId]
            );
          }
        }
      } catch (e) {}
      if (callId) {
        io.to(`call:${callId}`).emit('call-ended', { callId });
        try {
          const { dropCallAlerts } = require('../shared/lib/alertQueue');
          await dropCallAlerts(userId, callId);
          await dropCallAlerts(socket.userId, callId);
          if (call?.callerId) await dropCallAlerts(call.callerId, callId);
          if (call?.receiverId) await dropCallAlerts(call.receiverId, callId);
        } catch (e) {}
      }
      // Notify both legs from the call row so IncomingCall always clears.
      if (call?.callerId) emitToUser(call.callerId, 'call-ended', { callId }, { allowStale: true });
      if (call?.receiverId) emitToUser(call.receiverId, 'call-ended', { callId }, { allowStale: true });
      const delivered = emitToUser(userId, 'call-ended', { callId }, { allowStale: true });
      if (!delivered && call) {
        try {
          if (call.callerId === socket.userId && call.status !== 'connected') {
            const [callers] = await pool.execute(
              'SELECT fullName FROM users WHERE id = ?', [socket.userId]
            );
            sendExpoPush(userId || call.receiverId, {
              title: 'Missed call',
              body: `${callers[0]?.fullName || 'Someone'} — ${call.callType === 'video' ? 'video' : 'voice'} call`,
              data: { type: 'missed-call', callId, callerId: socket.userId },
              channelId: 'vymera-sys-call-v1',
            });
          }
        } catch (e) {
          console.warn('missed-call push failed:', e.message);
        }
      }
    });

    socket.on('call-hold', ({ callId, userId, held }) => {
      emitToUser(userId, 'call-held', { callId, held: !!held, userId: socket.userId }, { allowStale: true });
    });

    socket.on('webrtc-signal', ({ callId, userId, signal }) => {
      relayToPeer(userId, callId, 'webrtc-signal', { callId, signal, senderId: socket.userId });
    });

    // Callee Call screen is ready — ask the caller to replay the offer + ICE.
    socket.on('call-media-ready', ({ callId, userId }) => {
      relayToPeer(userId, callId, 'call-media-ready', { callId });
    });

    socket.on('disconnect', async () => {
      try {
        if (socket.userId) {
          const fullyOffline = removeOnline(socket.userId, socket.id);
          if (fullyOffline) {
            await pool.execute('UPDATE users SET isOnline = 0, lastSeen = NOW() WHERE id = ?', [socket.userId]);
            const [rows] = await pool.execute('SELECT lastSeen FROM users WHERE id = ?', [socket.userId]);
            notifyContacts(io, socket.userId, 'user-offline', {
              userId: socket.userId,
              lastSeen: rows[0]?.lastSeen || new Date().toISOString(),
            });
          }
          console.log('User disconnected:', socket.userId, fullyOffline ? '(all devices)' : '(other device still online)');
        }
      } catch (error) {
        console.error('Disconnect error:', error);
      }
    });
  });
};

// Lets HTTP controllers notify a user's live socket (e.g. after a REST send).
exports.notifyContacts = notifyContacts;
exports.getOnlineSocketId = (userId, opts) => getLiveSocket(userId, opts || {})?.id || null;
exports.getLiveSocket = getLiveSocket;
exports.getLiveSockets = getLiveSockets;
exports.emitToUser = emitToUser;
exports.emitToDevice = emitToDevice;
exports.dropOnline = dropOnline;
exports.announcePresence = (io, userId, online) => {
  if (!io || !userId) return;
  notifyContacts(io, userId, online ? 'user-online' : 'user-offline', {
    userId,
    lastSeen: new Date().toISOString(),
  });
};
exports.sendExpoPush = sendExpoPush;

// True when any of that user's devices is currently inside this chat room.
exports.isViewingChat = (io, chatId, userId) => {
  if (!io || !chatId || !userId) return false;
  const room = io.sockets?.adapter?.rooms?.get(`chat:${chatId}`);
  if (!room) return false;
  return getLiveSockets(userId, { allowStale: true }).some((s) => room.has(s.id));
};
