import AsyncStorage from '@react-native-async-storage/async-storage';
import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import {
  getChats,
  createChat,
  sendMessage,
  getMessages,
  editMessage,
  deleteMessage,
  markAsRead,
  starMessage,
} from '../../services/chatService';
import { encryptFor, ensureKeys, openMessage, plainOverCipher } from '../../utils/e2ee';
import { searchByAlphaId } from '../../services/userService';

const OUTBOX = '@outbox_messages';

const offlineError = (error) => {
  const msg = String(error?.message || '');
  // Encryption / validation failures are permanent — do not outbox them.
  if (/encrypt|e2ee|contact needs|Could not encrypt|validation/i.test(msg)) return false;
  if (error?.response) {
    const status = error.response.status;
    return status >= 500 || status === 408 || status === 429;
  }
  return (
    error?.code === 'ERR_NETWORK'
    || /network|timeout|offline|internet|failed to fetch|Network Error/i.test(msg)
  );
};

const retryableError = (error) => {
  if (offlineError(error)) return true;
  const status = error?.response?.status;
  return status === 401 || status === 403 || status === 408 || status === 429 || (status >= 500);
};

const rememberOutbox = async (arg) => {
  if (!arg?.tempId || !arg?.chatId) return;
  const raw = await AsyncStorage.getItem(OUTBOX);
  const list = raw ? JSON.parse(raw) : [];
  if (!list.some((item) => item.tempId === arg.tempId)) list.push(arg);
  await AsyncStorage.setItem(OUTBOX, JSON.stringify(list.slice(-40)));
};

const freshChatState = () => ({
  chats: [],
  currentChat: null,
  messages: {},
  isLoading: false,
  error: null,
  typingUsers: {},
  viewingChatId: null,
  viewingUserId: null,
  pendingStatus: {},
  presence: {},
});

function peerFromState(state, chatId, recipientId, recipientKey) {
  const myId = state.auth.user?._id || state.auth.user?.id;
  const chat = (state.chat.chats || []).find((c) => (c._id || c.id) === chatId);
  const other = (chat?.participants || []).find((p) => (p._id || p.id) !== myId);
  return {
    id: recipientId || other?._id || other?.id,
    publicKey: recipientKey || other?.e2eePublicKey,
  };
}

async function sealDirect(getState, arg) {
  const peer = peerFromState(getState(), arg.chatId, arg.recipientId, arg.recipientKey);
  if (peer.id && !peer.publicKey) {
    try {
      const fresh = await searchByAlphaId(peer.id);
      peer.publicKey = fresh?.user?.e2eePublicKey || null;
    } catch (e) {}
  }
  if (!peer.id || !peer.publicKey) {
    throw new Error('This contact needs to open Vymera once so messages can be encrypted.');
  }
  const authUser = getState().auth.user || {};
  const myId = authUser._id || authUser.id;
  let myKey = authUser.e2eePublicKey;
  if (!myKey) {
    try { myKey = (await ensureKeys()).publicKey; } catch (e) {}
  }
  const targets = [peer];
  if (myId && myKey && myId !== peer.id) targets.push({ id: myId, publicKey: myKey });
  const packed = JSON.stringify({
    text: arg.content ?? '',
    messageType: arg.messageType || 'text',
    mediaUrl: arg.mediaUrl || null,
    mediaMetadata: arg.mediaMetadata || null,
    duration: arg.duration || null,
    replyTo: arg.replyTo || null,
    replyToContent: arg.replyToContent || null,
    replySenderName: arg.replySenderName || null,
    forwardedFrom: arg.forwardedFrom || null,
  });
  const envelope = await encryptFor(targets, packed);
  if (!envelope) throw new Error('Could not encrypt this message.');
  return envelope;
}

export const getChatsAsync = createAsyncThunk(
  'chat/getChats',
  async (_, { rejectWithValue }) => {
    try {
      const response = await getChats();
      return response.chats;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to get chats');
    }
  }
);

export const createChatAsync = createAsyncThunk(
  'chat/createChat',
  async (userId, { rejectWithValue }) => {
    try {
      const response = await createChat(userId);
      return response.chat;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to create chat');
    }
  }
);

export const sendMessageAsync = createAsyncThunk(
  'chat/sendMessage',
  async (arg, { getState, rejectWithValue }) => {
    const { chatId, content, messageType, mediaUrl, mediaMetadata, duration, tempId } = arg;
    try {
      const envelope = await sealDirect(getState, arg);
      const response = await sendMessage(chatId, {
        content: envelope,
        messageType,
        replyTo: arg.replyTo,
        duration,
        forwardedFrom: arg.forwardedFrom || null,
        mediaUrl: arg.mediaUrl || null,
        mediaMetadata: arg.mediaMetadata || null,
      });
      return {
        chatId,
        tempId,
        message: {
          ...response.message,
          content,
          messageType: messageType || response.message.messageType,
          mediaUrl: mediaUrl || response.message?.mediaUrl || null,
          mediaMetadata: mediaMetadata || response.message?.mediaMetadata || null,
          duration: duration || null,
          replyTo: arg.replyTo || response.message?.replyTo || null,
          replyToContent: arg.replyToContent || null,
          replySenderName: arg.replySenderName || null,
          forwardedFrom: arg.forwardedFrom || response.message?.forwardedFrom || null,
        },
      };
    } catch (error) {
      if (offlineError(error) || retryableError(error)) {
        await rememberOutbox(arg).catch(() => {});
        return rejectWithValue(offlineError(error) ? 'offline' : 'retry');
      }
      return rejectWithValue(error.response?.data?.message || error.message || 'Failed to send message');
    }
  }
);

let flushingOutbox = false;
export const flushOutbox = createAsyncThunk('chat/flushOutbox', async (_, { dispatch }) => {
  try {
    const raw = await AsyncStorage.getItem(OUTBOX);
    const list = raw ? JSON.parse(raw) : [];
    if (!list.length) return;
    const flushedIds = new Set(list.map((i) => i.tempId).filter(Boolean));
    const left = [];
    for (const item of list) {
      const attempts = (item.attempts || 0) + 1;
      const result = await dispatch(sendMessageAsync({ ...item, attempts }));
      if (sendMessageAsync.fulfilled.match(result)) continue;
      // Keep on transient failures; drop only after many tries or permanent errors.
      const keep = result.payload === 'offline' || result.payload === 'retry';
      if (keep && attempts < 12) left.push({ ...item, attempts });
    }
    // Preserve items queued while this flush was running.
    try {
      const again = JSON.parse((await AsyncStorage.getItem(OUTBOX)) || '[]');
      again.forEach((item) => {
        if (item?.tempId && !flushedIds.has(item.tempId)) left.push(item);
      });
    } catch (e) {}
    await AsyncStorage.setItem(OUTBOX, JSON.stringify(left));
  } finally {
    flushingOutbox = false;
  }
}, {
  condition: () => {
    if (flushingOutbox) return false;
    flushingOutbox = true;
    return true;
  },
});

export const getMessagesAsync = createAsyncThunk(
  'chat/getMessages',
  async ({ chatId, page }, { getState, rejectWithValue }) => {
    try {
      const response = await getMessages(chatId, page);
      const myId = getState().auth.user?._id || getState().auth.user?.id;
      const messages = await Promise.all((response.messages || []).map((m) => openMessage(m, myId)));
      try {
        const { rememberMessages } = require('../../utils/messageCache');
        await rememberMessages(chatId, messages);
      } catch (e) {}
      return { chatId, messages, hasMore: false };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to get messages');
    }
  }
);

export const editMessageAsync = createAsyncThunk(
  'chat/editMessage',
  async ({ chatId, messageId, content }, { getState, rejectWithValue }) => {
    try {
      const envelope = await sealDirect(getState, { chatId, content, messageType: 'text' });
      const response = await editMessage(chatId, messageId, { content: envelope });
      return { chatId, message: { ...response.message, content, messageType: 'text' } };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || error.message || 'Failed to edit message');
    }
  }
);

export const deleteMessageAsync = createAsyncThunk(
  'chat/deleteMessage',
  async ({ chatId, messageId }, { rejectWithValue }) => {
    try {
      await deleteMessage(chatId, messageId);
      return { chatId, messageId };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to delete message');
    }
  }
);

export const markAsReadAsync = createAsyncThunk(
  'chat/markAsRead',
  async (chatId, { rejectWithValue }) => {
    try {
      await markAsRead(chatId);
      return chatId;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to mark as read');
    }
  }
);

export const starMessageAsync = createAsyncThunk(
  'chat/starMessage',
  async ({ chatId, messageId, isStarred }, { rejectWithValue }) => {
    try {
      await starMessage(chatId, messageId, { isStarred });
      return { chatId, messageId, isStarred };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to star message');
    }
  }
);

const STATUS_RANK = { sending: 0, sent: 1, delivered: 2, read: 3 };
const keepStatus = (current, incoming) =>
  (STATUS_RANK[current] || 0) >= (STATUS_RANK[incoming] || 0) ? current : incoming;

const messageTime = (m) => Date.parse(m?.createdAt || '') || 0;

const sortMessages = (list) =>
  [...list].sort((a, b) => {
    const delta = messageTime(a) - messageTime(b);
    if (delta) return delta;
    return String(a?._id || '').localeCompare(String(b?._id || ''));
  });

// Merge by id, then keep oldest → newest. A refetch must not prepend a
// brand-new message, or the inverted list shows it at the top.
const mergeMessages = (existing, incoming) => {
  const map = new Map();
  (existing || []).forEach((m) => {
    if (m?._id) map.set(m._id, m);
  });
  (incoming || []).forEach((m) => {
    if (!m?._id) return;
    const prev = map.get(m._id) || {};
    const merged = plainOverCipher(prev, m);
    map.set(m._id, {
      ...merged,
      status: keepStatus(prev.status, m.status),
      replyTo: m.replyTo || prev.replyTo,
      replyToContent: m.replyToContent || prev.replyToContent,
      replySenderName: m.replySenderName || prev.replySenderName,
      forwardedFrom: m.forwardedFrom || prev.forwardedFrom,
      isStarred: !!(m.isStarred || prev.isStarred),
    });
  });
  return sortMessages(map.values());
};

const chatActivity = (c) => Date.parse(c?.lastMessage?.createdAt || c?.lastMessageAt || '') || 0;

const sortChats = (list) =>
  [...(list || [])].sort((a, b) => {
    if (!!b.isPinned !== !!a.isPinned) return (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    return chatActivity(b) - chatActivity(a);
  });

const chatSlice = createSlice({
  name: 'chat',
  initialState: freshChatState(),
  reducers: {
    setCurrentChat: (state, action) => {
      state.currentChat = action.payload;
    },
    patchChat: (state, action) => {
      const { chatId, ...patch } = action.payload || {};
      const chat = state.chats.find((c) => (c._id || c.id) === chatId);
      if (!chat) return;
      Object.assign(chat, patch);
      state.chats = sortChats(state.chats);
    },
    // Hydrate from the on-disk cache so the app shows content instantly
    // on open — the network fetch then merges updates on top.
    hydrateChats: (state, action) => {
      if (!Array.isArray(action.payload) || !action.payload.length) return;
      if (!state.chats.length) {
        state.chats = sortChats(action.payload);
        return;
      }
      const cached = new Map(action.payload.map((c) => [c._id || c.id, c]));
      state.chats = state.chats.map((c) => {
        const old = cached.get(c._id || c.id);
        if (old?.lastMessage?.content && !c.lastMessage?.content) {
          return { ...c, lastMessage: old.lastMessage, pendingDelivery: false };
        }
        return c;
      });
    },
    hydrateMessages: (state, action) => {
      const { chatId, messages } = action.payload || {};
      if (!chatId || !Array.isArray(messages)) return;
      const existing = state.messages[chatId] || [];
      if (existing.length) return;
      const seen = new Set();
      state.messages[chatId] = sortMessages(messages.filter((m) => {
        if (!m?._id || seen.has(m._id)) return false;
        seen.add(m._id);
        return true;
      }));
    },
    addMessage: (state, action) => {
      const { chatId, message } = action.payload;
      if (!message || !message._id) return;
      if (!state.messages[chatId]) {
        state.messages[chatId] = [];
      }
      // Skip duplicates (socket echo + REST response can both carry the message)
      const queued = state.pendingStatus?.[message._id];
      if (queued) {
        message.status = keepStatus(message.status, queued);
        delete state.pendingStatus[message._id];
      }
      const existingIndex = state.messages[chatId].findIndex((m) => m._id === message._id);
      if (existingIndex === -1) {
        state.messages[chatId].push(message);
      } else {
        const prev = state.messages[chatId][existingIndex];
        const merged = plainOverCipher(prev, message);
        merged.status = keepStatus(prev.status, message.status);
        state.messages[chatId][existingIndex] = merged;
      }
      let chatRow = state.chats.find((c) => (c._id || c.id) === chatId);
      if (chatRow) {
        chatRow.lastMessage = plainOverCipher(chatRow.lastMessage, message);
        chatRow.lastMessageAt = message.createdAt || chatRow.lastMessageAt || new Date().toISOString();
        chatRow.pendingDelivery = false;
      } else if (message) {
        // First message in a blank + chat — now it belongs on the list.
        state.chats.unshift({
          _id: chatId,
          id: chatId,
          lastMessage: message,
          lastMessageAt: message.createdAt || new Date().toISOString(),
        });
      }
      state.chats = sortChats(state.chats);
      state.messages[chatId] = sortMessages(state.messages[chatId]);
    },
    updateMessage: (state, action) => {
      const { chatId, messageId, updates } = action.payload;
      if (state.messages[chatId]) {
        const messageIndex = state.messages[chatId].findIndex(m => m._id === messageId);
        if (messageIndex !== -1) {
          state.messages[chatId][messageIndex] = plainOverCipher(
            state.messages[chatId][messageIndex],
            { ...state.messages[chatId][messageIndex], ...updates }
          );
        }
      }
    },
    updateMessageStatus: (state, action) => {
      const { chatId, status } = action.payload;
      if (state.messages[chatId]) {
        state.messages[chatId].forEach((message) => {
          const senderId = message?.sender?._id || message?.sender?.id || message?.senderId;
          if (!senderId || senderId === action.payload.userId) return;
          message.status = keepStatus(message.status, status);
        });
      }
      // Keep chat-list preview ticks in sync (single → double → blue).
      const chat = state.chats.find((c) => (c._id || c.id) === chatId);
      if (chat?.lastMessage) {
        const lmSender = chat.lastMessage?.sender?._id
          || chat.lastMessage?.sender?.id
          || chat.lastMessage?.senderId;
        if (lmSender && lmSender !== action.payload.userId) {
          chat.lastMessage.status = keepStatus(chat.lastMessage.status, status);
        }
      }
    },
    updateSingleMessageStatus: (state, action) => {
      const { messageId, status } = action.payload;
      Object.keys(state.messages).forEach(chatId => {
        const messageIndex = state.messages[chatId].findIndex(m => m._id === messageId);
        if (messageIndex !== -1) {
          const current = state.messages[chatId][messageIndex].status;
          state.messages[chatId][messageIndex].status = keepStatus(current, status);
        } else {
          if (!state.pendingStatus) state.pendingStatus = {};
          state.pendingStatus[messageId] = keepStatus(state.pendingStatus[messageId], status);
        }
        const chat = state.chats.find((c) => (c._id || c.id) === chatId);
        if (chat?.lastMessage && (chat.lastMessage._id === messageId || chat.lastMessage.id === messageId)) {
          chat.lastMessage.status = keepStatus(chat.lastMessage.status, status);
        }
      });
    },
    restoreBackup: (state, action) => {
      const { chats, messages } = action.payload || {};
      if (Array.isArray(chats)) state.chats = chats;
      if (messages && typeof messages === 'object') state.messages = messages;
    },
    setViewingChat: (state, action) => {
      const { chatId, userId } = action.payload || {};
      state.viewingChatId = chatId || null;
      state.viewingUserId = userId || null;
      if (chatId) zeroUnread(state, chatId, userId);
    },
    removeMessage: (state, action) => {
      const { chatId, messageId } = action.payload || {};
      if (chatId && state.messages[chatId]) {
        state.messages[chatId] = state.messages[chatId].filter((m) => m._id !== messageId);
      }
    },
    clearChatMessages: (state, action) => {
      const { chatId } = action.payload || {};
      if (!chatId) return;
      state.messages[chatId] = [];
      const chat = state.chats.find((c) => (c._id || c.id) === chatId);
      if (chat) {
        chat.lastMessage = null;
        chat.unreadCount = {};
        chat.unreadForUser = 0;
      }
    },
    purgeExpiredMessages: (state, action) => {
      const { chatId, days } = action.payload || {};
      if (!chatId || !days || !state.messages[chatId]) return;
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      state.messages[chatId] = state.messages[chatId].filter((m) => {
        const t = Date.parse(m.createdAt || '') || 0;
        return !t || t >= cutoff;
      });
    },
    setTypingStatus: (state, action) => {
      const { chatId, userId, isTyping } = action.payload;
      if (!state.typingUsers[chatId]) {
        state.typingUsers[chatId] = [];
      }
      if (isTyping) {
        if (!state.typingUsers[chatId].includes(userId)) {
          state.typingUsers[chatId].push(userId);
        }
      } else {
        state.typingUsers[chatId] = state.typingUsers[chatId].filter(id => id !== userId);
      }
    },
    clearError: (state) => {
      state.error = null;
    },
    setPresence: (state, action) => {
      const { userId, online, lastSeen, hidden } = action.payload || {};
      if (!userId) return;
      if (!state.presence) state.presence = {};
      const personHidden = (person) => hidden || person?.lastSeenPrivacy === 'nobody';
      let blocked = !!hidden;
      state.chats.forEach((chat) => {
        (chat.participants || []).forEach((person) => {
          if ((person._id || person.id) !== userId) return;
          if (personHidden(person)) {
            blocked = true;
            person.isOnline = false;
            person.lastSeen = null;
            return;
          }
          person.isOnline = !!online;
          if (lastSeen) person.lastSeen = lastSeen;
        });
      });
      state.presence[userId] = blocked
        ? { online: false, lastSeen: null }
        : { online: !!online, lastSeen: lastSeen || state.presence[userId]?.lastSeen || null };
    },
    applyPrivacy: (state, action) => {
      const data = action.payload || {};
      const userId = data.userId;
      if (!userId) return;
      if (!state.presence) state.presence = {};
      const hideSeen = data.lastSeenPrivacy === 'nobody';
      state.presence[userId] = {
        online: hideSeen ? false : !!data.isOnline,
        lastSeen: hideSeen ? null : (data.lastSeen || null),
      };
      state.chats.forEach((chat) => {
        (chat.participants || []).forEach((person) => {
          if ((person._id || person.id) !== userId) return;
          person.lastSeenPrivacy = data.lastSeenPrivacy;
          person.profilePhotoPrivacy = data.profilePhotoPrivacy;
          person.statusMessagePrivacy = data.statusMessagePrivacy;
          person.isOnline = hideSeen ? false : !!data.isOnline;
          person.lastSeen = hideSeen ? null : data.lastSeen;
          if (data.profilePhotoPrivacy === 'nobody') person.profilePicture = null;
          else if (data.profilePicture) person.profilePicture = data.profilePicture;
          if (data.statusMessagePrivacy === 'nobody') person.bio = '';
          else if (data.bio != null) person.bio = data.bio;
        });
      });
    },
  },
  extraReducers: (builder) => {
    builder
      // Get Chats
      .addCase(getChatsAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(getChatsAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        const prev = new Map(state.chats.map((c) => [c._id || c.id, c]));
        const seen = new Set();
        const merged = (action.payload || []).map((c) => {
          const id = c._id || c.id;
          seen.add(id);
          const old = prev.get(id);
          let next = c;
          if (old?.lastMessage?.content && !c.lastMessage?.content) {
            // Keep local plaintext, but take the newer delivery/read status
            // from the server so ticks do not stay stuck on single ✓.
            next = {
              ...c,
              lastMessage: {
                ...old.lastMessage,
                status: keepStatus(old.lastMessage.status, c.lastMessage?.status),
                createdAt: c.lastMessage?.createdAt || old.lastMessage.createdAt,
              },
              pendingDelivery: old.pendingDelivery,
            };
          } else if (old?.lastMessage && c.lastMessage) {
            next = {
              ...c,
              lastMessage: {
                ...c.lastMessage,
                content: c.lastMessage.content || old.lastMessage.content,
                status: keepStatus(old.lastMessage.status, c.lastMessage.status),
              },
            };
          }
          // Keep local pin/mute/archive/favorite if the API response omitted them
          // (older server builds) so the list does not flicker or reset.
          if (old) {
            next = {
              ...next,
              isPinned: c.isPinned != null ? c.isPinned : old.isPinned,
              isMuted: c.isMuted != null ? c.isMuted : old.isMuted,
              isArchived: c.isArchived != null ? c.isArchived : old.isArchived,
              isFavorite: c.isFavorite != null ? c.isFavorite : old.isFavorite,
            };
          }
          return next;
        });
        // The server does not keep chat history. Never drop a conversation
        // that still exists on this phone just because the server list is empty.
        prev.forEach((old, id) => {
          if (!seen.has(id) && old?.lastMessage) merged.push(old);
        });
        state.chats = sortChats(merged);
        if (state.viewingChatId) zeroUnread(state, state.viewingChatId, state.viewingUserId);
      })
      .addCase(getChatsAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Create Chat
      .addCase(createChatAsync.fulfilled, (state, action) => {
        // Keep the row for ChatScreen navigation, but do NOT invent lastMessageAt —
        // blank chats stay hidden from the main list until the first message.
        const chat = { ...action.payload, localOpen: false };
        if (!chat.lastMessage) {
          delete chat.lastMessageAt;
        }
        const id = chat._id || chat.id;
        const prev = state.chats.find((c) => (c._id || c.id) === id);
        if (prev?.lastMessage) {
          chat.lastMessage = prev.lastMessage;
          chat.lastMessageAt = prev.lastMessageAt;
        }
        state.chats = [chat, ...state.chats.filter((c) => (c._id || c.id) !== id)];
      })
      // Send Message
      .addCase(sendMessageAsync.fulfilled, (state, action) => {
        const { chatId, message, tempId } = action.payload;
        if (!state.messages[chatId]) {
          state.messages[chatId] = [];
        }
        // Replace the optimistic temp message, and never push a duplicate _id
        if (tempId) {
          state.messages[chatId] = state.messages[chatId].filter((m) => m._id !== tempId);
        }
        if (message?._id && state.pendingStatus?.[message._id]) {
          message.status = keepStatus(message.status, state.pendingStatus[message._id]);
          delete state.pendingStatus[message._id];
        }
        const existingIndex = message?._id
          ? state.messages[chatId].findIndex((m) => m._id === message._id)
          : -1;
        if (existingIndex >= 0) {
          const prev = state.messages[chatId][existingIndex];
          const merged = plainOverCipher(prev, message);
          merged.status = keepStatus(prev.status, message.status);
          state.messages[chatId][existingIndex] = merged;
        } else if (message?._id) {
          state.messages[chatId].push(message);
        }
        state.messages[chatId] = sortMessages(state.messages[chatId]);
        let chat = state.chats.find((c) => c._id === chatId || c.id === chatId);
        if (!chat && message) {
          // First outbound message — promote blank chat onto the list.
          chat = {
            _id: chatId,
            id: chatId,
            participants: message.sender ? [message.sender] : [],
            lastMessage: message,
            lastMessageAt: message.createdAt || new Date().toISOString(),
          };
          state.chats.unshift(chat);
        } else if (chat && message) {
          chat.lastMessage = message;
          chat.lastMessageAt = message.createdAt || chat.lastMessageAt || new Date().toISOString();
        }
        state.chats = sortChats(state.chats);
      })
      .addCase(sendMessageAsync.rejected, (state, action) => {
        // Mark optimistic temp message as failed instead of leaving it "sending"
        const { tempId, chatId } = action.meta.arg || {};
        if (tempId && state.messages[chatId]) {
          const temp = state.messages[chatId].find((m) => m._id === tempId);
          // Offline queue: keep clock (sending). Never promote to single grey
          // until the server accepts the message.
          if (temp) temp.status = action.payload === 'offline' || action.payload === 'retry' ? 'sending' : 'failed';
        }
      })
      // Get Messages
      .addCase('auth/logout/fulfilled', () => freshChatState())
      .addCase('auth/logout/rejected', () => freshChatState())
      .addCase(getMessagesAsync.fulfilled, (state, action) => {
        const { chatId, messages } = action.payload;
        if (!state.messages[chatId]) {
          state.messages[chatId] = [];
        }
        // Re-fetches (screen remount, pull-to-refresh) return messages
        // that are already in state — merge updates into them and only
        // prepend genuinely-new rows, so nothing ever renders twice.
        state.messages[chatId] = mergeMessages(state.messages[chatId], messages);
        const latest = state.messages[chatId][state.messages[chatId].length - 1];
        const chat = state.chats.find((c) => (c._id || c.id) === chatId);
        if (chat && latest?.content && !latest.locked) {
          chat.lastMessage = latest;
          chat.pendingDelivery = false;
        }
      })
      // Edit Message
      .addCase(editMessageAsync.fulfilled, (state, action) => {
        const { chatId, message } = action.payload;
        const messageIndex = state.messages[chatId]?.findIndex(m => m._id === message._id);
        if (messageIndex !== -1) {
          state.messages[chatId][messageIndex] = message;
        }
      })
      // Delete Message
      .addCase(deleteMessageAsync.fulfilled, (state, action) => {
        const { chatId, messageId } = action.payload;
        state.messages[chatId] = state.messages[chatId]?.filter(m => m._id !== messageId);
      })
      .addCase(starMessageAsync.fulfilled, (state, action) => {
        const { chatId, messageId, isStarred } = action.payload || {};
        const list = state.messages[chatId];
        if (!list) return;
        const row = list.find((m) => m._id === messageId);
        if (row) row.isStarred = !!isStarred;
      });
  },
});

function zeroUnread(state, chatId, userId) {
  const chat = state.chats.find((c) => c._id === chatId || c.id === chatId);
  if (!chat) return;
  chat.unreadForUser = 0;
  if (chat.unreadCount && typeof chat.unreadCount === 'object' && userId) {
    chat.unreadCount[userId] = 0;
  }
}

export const { setCurrentChat, patchChat, addMessage, updateMessage, updateMessageStatus, updateSingleMessageStatus, restoreBackup, setViewingChat, removeMessage, clearChatMessages, purgeExpiredMessages, setTypingStatus, clearError, hydrateChats, hydrateMessages, setPresence, applyPrivacy } = chatSlice.actions;
export default chatSlice.reducer;
