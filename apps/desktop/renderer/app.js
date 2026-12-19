/* Vymera Desktop renderer — QR pairing, chats, groups, channels,
 * and 1:1 voice/video calls (WebRTC over socket.io signalling —
 * same protocol as the mobile app). */

const $ = (sel) => document.querySelector(sel);

const LS = {
  server: 'vymera_server',
  token: 'vymera_token',
  user: 'vymera_user',
  deviceId: 'vymera_device_id',
};

const jwtPayload = (token) => {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return {};
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json);
  } catch (e) {
    return {};
  }
};

const deviceIdOf = () =>
  localStorage.getItem(LS.deviceId)
  || jwtPayload(TOKEN)?.deviceId
  || null;

const E2EE = () => window.VymeraE2EE;

// When the page is served by the production host, always use it — a stale
// "localhost" left in localStorage must never hijack the connection.
const servedFromWeb = typeof location !== 'undefined' &&
  !/^(localhost|127\.0\.0\.1)(:|$)/.test(location.hostname);
let SERVER = 'https://api.vymera.app';
{
  const saved = localStorage.getItem(LS.server);
  if (servedFromWeb) {
    SERVER = location.origin; // same host that served the page
  } else if (saved && !/localhost|127\.0\.0\.1/.test(saved)) {
    SERVER = saved;
  } else if (saved) {
    SERVER = saved; // Electron dev: honour whatever was configured
  }
  if (servedFromWeb) localStorage.setItem(LS.server, SERVER);
}
let TOKEN = localStorage.getItem(LS.token) || null;
let ME = JSON.parse(localStorage.getItem(LS.user) || 'null');

let socket = null;
let socketReady = false;
let chats = [];
let groups = [];
let channels = [];
let active = null; // { type: 'chat'|'group'|'channel', data }
let activeTab = 'chats';
let pollTimer = null;
let qrRefreshTimer = null;
let pairGeneration = 0;
let typingTimeout = null;
let typingSent = false;
let e2eePollTimer = null;
let syncTimer = null;
const renderedIds = new Set();

// Call state
let call = null; // { callId, peerId, peerName, peerAvatar, callType, isCaller }
let pc = null;
let localStream = null;
let remoteStream = null;
let pendingCandidates = [];
let hasRemoteDesc = false;
let offerSent = false;
let answered = false;
let signalBuffer = [];
let lastRemoteSdp = null;
let lastAnswerSdp = null;
let replayTimer = null;
let pingInterval = null;
let ringTimeout = null;
let callTimer = null;
let callStartTs = null;

let ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:80?transport=tcp',
        'turn:openrelay.metered.ca:443',
        'turns:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 4,
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
};

let iceLoaded = false;
async function ensureIceServers() {
  if (iceLoaded) return ICE_SERVERS;
  try {
    const res = await api('/calls/ice-servers');
    if (Array.isArray(res?.iceServers) && res.iceServers.length) {
      ICE_SERVERS = {
        iceServers: res.iceServers,
        iceCandidatePoolSize: res.iceCandidatePoolSize ?? 4,
        bundlePolicy: res.bundlePolicy || 'max-bundle',
        rtcpMuxPolicy: res.rtcpMuxPolicy || 'require',
      };
    }
  } catch (e) {
    /* keep built-in STUN/TURN fallback */
  }
  iceLoaded = true;
  return ICE_SERVERS;
}

let ringAudioCtx = null;
let ringOscTimer = null;
function startRingtone() {
  stopRingtone();
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ringAudioCtx = new Ctx();
    const beep = () => {
      if (!ringAudioCtx) return;
      const osc = ringAudioCtx.createOscillator();
      const gain = ringAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 440;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ringAudioCtx.destination);
      osc.start();
      setTimeout(() => { try { osc.stop(); } catch (e) {} }, 350);
    };
    beep();
    ringOscTimer = setInterval(beep, 1400);
  } catch (e) {}
}
function stopRingtone() {
  clearInterval(ringOscTimer);
  ringOscTimer = null;
  try { ringAudioCtx?.close(); } catch (e) {}
  ringAudioCtx = null;
}

/* ---------- helpers ---------- */

const api = async (path, opts = {}) => {
  const res = await fetch(`${SERVER}/api${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && TOKEN) {
    logout();
    throw new Error(data.message || 'Session ended');
  }
  if (!res.ok) throw new Error(data.message || 'Request failed');
  return data;
};

const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

const mediaUrl = (url) => {
  if (!url) return null;
  return /^https?:\/\//.test(url) ? url : `${SERVER}${url}`;
};

const fmtTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const initials = (name = '?') => (name.trim()[0] || '?').toUpperCase();
const myId = () => ME?.id || ME?._id;
const uid = (u) => u?.id || u?._id;

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,#00a884,#025144)',
  'linear-gradient(135deg,#53bdeb,#0b4f8a)',
  'linear-gradient(135deg,#a855f7,#5b21b6)',
  'linear-gradient(135deg,#f59e0b,#b45309)',
  'linear-gradient(135deg,#ef4444,#991b1b)',
  'linear-gradient(135deg,#10b981,#047857)',
  'linear-gradient(135deg,#ec4899,#9d174d)',
  'linear-gradient(135deg,#6366f1,#3730a3)',
];
const avatarStyle = (name = '') => {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `background:${AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length]}`;
};

const setAvatar = (el, user, fallbackName) => {
  const pic = user && mediaUrl(user.profilePicture || user.avatar || user.groupPicture || user.channelPicture);
  const label = user?.fullName || fallbackName || user?.name || '?';
  el.innerHTML = `${esc(initials(label))}${pic ? `<img src="${esc(pic)}" alt="" onerror="this.remove()" />` : ''}`;
  el.style.cssText = avatarStyle(label);
};

const scrollBottom = () => {
  const box = $('#messages');
  box.scrollTop = box.scrollHeight;
};

/* ---------- QR pairing ---------- */

const showPair = () => {
  $('#chatView').classList.add('hidden');
  $('#pairView').classList.remove('hidden');
  if (window.vymeraDesktop) {
    document.querySelector('.server-row')?.classList.add('hidden');
  }
  $('#serverInput').value = SERVER;
  startPairing();
};

async function startPairing() {
  const generation = ++pairGeneration;
  clearInterval(pollTimer);
  clearTimeout(qrRefreshTimer);
  $('#pairError').textContent = '';
  $('#refreshQrBtn').classList.add('hidden');
  $('#qrStatus').textContent = 'Connecting…';
  $('#qrImg').src = '';

  SERVER = $('#serverInput').value.trim().replace(/\/+$/, '') || SERVER;
  localStorage.setItem(LS.server, SERVER);

  let session;
  try {
    const res = await fetch(`${SERVER}/api/pairing/session`, { method: 'POST' });
    session = await res.json();
    if (!session.success) throw new Error(session.message || 'Failed');
  } catch (e) {
    $('#qrStatus').textContent = window.vymeraDesktop ? 'Could not connect' : 'Could not reach server';
    $('#pairError').textContent = window.vymeraDesktop
      ? 'Check your internet connection and try again.'
      : `Cannot connect to ${SERVER}. Is the backend running?`;
    $('#refreshQrBtn').classList.remove('hidden');
    return;
  }

  try {
    $('#qrImg').src = await window.vymera.makeQr(session.qrPayload);
    $('#qrStatus').textContent = 'Scan with the Vymera mobile app';
  } catch (e) {
    $('#qrStatus').textContent = 'Failed to render QR code';
    $('#refreshQrBtn').classList.remove('hidden');
    return;
  }

  const { sessionId, secret } = session;
  // Refresh before session TTL (~3 min), not every 20s — fast refresh
  // raced the phone scan and dropped E2EE keys from the approve response.
  qrRefreshTimer = setTimeout(() => {
    if (generation === pairGeneration) startPairing();
  }, 140000);
  pollTimer = setInterval(async () => {
    if (generation !== pairGeneration) return;
    try {
      const res = await fetch(
        `${SERVER}/api/pairing/session/${sessionId}?secret=${secret}`
      );
      const data = await res.json().catch(() => ({}));
      if (res.status === 404 || res.status === 403 || data.message === 'Session expired') {
        clearInterval(pollTimer);
        if (generation === pairGeneration) startPairing();
        return;
      }
      if (data.status === 'approved' && data.token && data.user) {
        clearInterval(pollTimer);
        clearTimeout(qrRefreshTimer);
        TOKEN = data.token;
        ME = data.user;
        localStorage.setItem(LS.token, TOKEN);
        localStorage.setItem(LS.user, JSON.stringify(ME));
        const linkedDevice = data.deviceId || jwtPayload(TOKEN)?.deviceId;
        if (linkedDevice) localStorage.setItem(LS.deviceId, linkedDevice);
        if (data.e2ee?.publicKey && data.e2ee?.secretKey) {
          E2EE()?.saveKeys(data.e2ee);
        }
        enterChat();
        // Immediately chase keys if the approve race missed them.
        syncE2eeKeys({ aggressive: true });
      }
    } catch (e) {
      $('#qrStatus').textContent = 'Reconnecting…';
    }
  }, 2000);
}

/* ---------- socket ---------- */

function loadSocketClient() {
  return new Promise((resolve, reject) => {
    if (window.io) return resolve();
    const s = document.createElement('script');
    s.src = `${SERVER}/socket.io/socket.io.js`;
    s.onload = resolve;
    s.onerror = () => reject(new Error('socket.io client load failed'));
    document.head.appendChild(s);
  });
}

function joinActiveRoom() {
  if (!socket || !socketReady || !active) return;
  if (active.type === 'chat') {
    socket.emit('join-chat', { chatId: active.data.id });
    socket.emit('mark-read', { chatId: active.data.id });
  } else if (active.type === 'group') {
    socket.emit('join-group', { groupId: active.data.id || active.data._id });
  }
}

let heartbeatTimer = null;

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat() {
  stopHeartbeat();
  const beat = () => {
    if (!socket?.connected) return;
    socket.emit('heartbeat');
    socket.emit('presence', { active: !document.hidden });
  };
  beat();
  heartbeatTimer = setInterval(beat, 12000);
}

async function connectSocket() {
  await loadSocketClient();
  if (socket) {
    try { socket.removeAllListeners(); } catch (e) {}
    try { socket.disconnect(); } catch (e) {}
    socket = null;
  }
  socket = window.io(SERVER, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });

  socket.on('connect', () => {
    socketReady = false;
    socket.emit('authenticate', { userId: myId(), token: TOKEN });
  });

  socket.on('authenticated', (data) => {
    socketReady = !!data?.success;
    const input = $('#msgInput');
    if (input) input.placeholder = socketReady ? 'Type a message' : 'Connecting…';
    if (socketReady) {
      joinActiveRoom();
      startHeartbeat();
      // Catch up anything missed while the socket was down.
      loadChats().catch(() => {});
      loadGroups().catch(() => {});
      loadChannels().catch(() => {});
      refreshActiveMessages();
    } else if (data?.message && /logged out/i.test(data.message)) {
      logout({ skipServer: true });
    }
  });

  socket.on('disconnect', () => {
    socketReady = false;
  });

  socket.on('force-logout', () => {
    logout({ skipServer: true });
  });

  socket.on('new-message', ({ chatId, message }) => {
    const c = chats.find((x) => x.id === chatId);
    if (c) {
      c.lastMessage = message;
      c.updatedAt = message.createdAt;
    }
    if (active?.type === 'chat' && active.data.id === chatId) {
      appendMessage(message);
      socket.emit('mark-read', { chatId });
    } else {
      if (c) {
        let map = parseJsonField(c.unreadCount);
        map[myId()] = (map[myId()] || 0) + 1;
        c.unreadCount = map;
      }
      notifyIncoming(c ? (otherUser(c)?.fullName || 'New message') : 'New message', message, {
        type: 'chat',
        id: chatId,
      });
      renderChatList();
    }
  });

  socket.on('new-group-message', ({ groupId, message }) => {
    const g = groups.find((x) => (x.id || x._id) === groupId);
    if (g) g.updatedAt = message.createdAt;
    if (active?.type === 'group' && (active.data.id || active.data._id) === groupId) {
      appendMessage(message);
    } else {
      notifyIncoming(g?.name || 'Group', message, {
        type: 'group',
        id: groupId,
      });
      renderGroupList();
    }
  });

  socket.on('user-typing', ({ chatId, isTyping }) => {
    if (active?.type === 'chat' && active.data.id === chatId) {
      const el = $('#chatStatus');
      el.textContent = isTyping ? 'typing…' : '';
      el.classList.toggle('online', !!isTyping);
    }
  });

  socket.on('message-delivered', ({ messageId, status }) => updateTicks(messageId, status));

  socket.on('messages-read', ({ chatId }) => {
    if (active?.type === 'chat' && active.data.id === chatId) {
      document.querySelectorAll('.bubble.out .ticks').forEach((el) => el.classList.add('read'));
    }
  });

  socket.on('user-online', ({ userId }) => setUserOnline(userId, true));
  socket.on('user-offline', ({ userId }) => setUserOnline(userId, false));

  // Calls — register every connect so reconnect never drops the ring handler
  socket.on('incoming-call', onIncomingCall);
  socket.on('call-answered', onCallAnswered);
  socket.on('call-rejected', onCallRejected);
  socket.on('call-ended', onCallEnded);
  socket.on('call-media-ready', onCallMediaReady);
  socket.on('webrtc-signal', onSignal);
}

document.addEventListener('visibilitychange', () => {
  if (!socket?.connected || !TOKEN) return;
  socket.emit('presence', { active: !document.hidden });
  socket.emit('heartbeat');
  if (!document.hidden && !socketReady) {
    socket.emit('authenticate', { userId: myId(), token: TOKEN });
  }
});

// Re-fetch the open conversation and append anything we missed (deduped by renderedIds).
async function refreshActiveMessages() {
  if (!active || !TOKEN) return;
  try {
    if (active.type === 'chat') {
      const res = await api(`/chats/${active.data.id}/messages?limit=100`);
      (res.messages || []).forEach(appendMessage);
    } else if (active.type === 'group') {
      const res = await api(`/groups/${active.data.id || active.data._id}/messages?limit=100`);
      (res.messages || []).forEach(appendMessage);
    } else if (active.type === 'channel') {
      const res = await api(`/channels/${active.data.id || active.data._id}/posts?limit=50`);
      (res.posts || []).forEach((p) =>
        appendMessage({
          id: p.id,
          senderId: '__channel__',
          content: p.content || p.title || '',
          messageType: p.mediaUrl ? 'image' : 'text',
          mediaUrl: p.mediaUrl,
          createdAt: p.publishedAt || p.createdAt,
        })
      );
    }
  } catch (e) {}
}

function desktopAppInBackground() {
  try {
    if (window.vymeraDesktop?.isBackground?.()) return true;
  } catch (e) {}
  return document.hidden || !document.hasFocus();
}

function raiseDesktopOrBrowserNotification({ kind, title, body, tag, conversation }) {
  if (window.vymeraDesktop?.notify) {
    window.vymeraDesktop.notify({ kind, title, body, tag, conversation });
    return;
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    const n = new Notification(title, { body, tag, data: conversation || {} });
    n.onclick = () => {
      window.focus();
      if (conversation?.type && conversation?.id) openConversation(conversation.type, conversation.id);
    };
  }
}

// In-app toast + OS notification for messages arriving while the tab is hidden/unfocused.
function notifyIncoming(title, message, conversation) {
  try {
    const opened = E2EE()?.openMessage?.(message, myId()) || message;
    const preview = (opened.content || '').slice(0, 80) || 'New message';
    if (desktopAppInBackground()) {
      raiseDesktopOrBrowserNotification({
        kind: 'message',
        title,
        body: preview,
        tag: 'vymera-msg',
        conversation: conversation || null,
      });
    } else {
      const el = document.createElement('div');
      el.className = 'msg-toast';
      el.innerHTML = `<b>${esc(title)}</b><span>${esc(preview)}</span>`;
      document.body.appendChild(el);
      requestAnimationFrame(() => el.classList.add('show'));
      setTimeout(() => {
        el.classList.remove('show');
        setTimeout(() => el.remove(), 300);
      }, 3500);
      el.onclick = () => {
        el.remove();
        window.focus();
        if (conversation?.type && conversation?.id) openConversation(conversation.type, conversation.id);
      };
    }
  } catch (e) {}
}

function setUserOnline(userId, on) {
  const c = chats.find((x) => otherId(x) === userId);
  if (!c) return;
  c._online = on;
  if (active?.type === 'chat' && active.data.id === c.id) setHeaderStatus();
}

/* ---------- chat list ---------- */

const otherUser = (chat) => {
  const me = myId();
  const parts = Array.isArray(chat.participants) ? chat.participants : [];
  const hit = parts.find((p) => (p?.id || p?._id) && (p.id || p._id) !== me);
  if (hit) return hit;
  return chat.senderId === me ? chat.receiver : chat.sender;
};

const otherId = (chat) => uid(otherUser(chat));

const parseJsonField = (v, fb = {}) => {
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return fb; }
  }
  return v || fb;
};

const unreadFor = (chat) => (parseJsonField(chat.unreadCount)[myId()] || 0);

async function loadChats() {
  const data = await api('/chats');
  chats = data.chats || data || [];
  renderChatList();
}

function chatItemHtml({ id, name, pic, sub, time, unread, activeFlag }) {
  return `
    <div class="chat-item ${activeFlag ? 'active' : ''}" data-id="${id}">
      <div class="avatar" style="${avatarStyle(name)}">${esc(initials(name))}${pic ? `<img src="${esc(pic)}" alt="" onerror="this.remove()" />` : ''}</div>
      <div class="chat-item-info">
        <div class="chat-item-top">
          <span class="chat-item-name">${esc(name || 'Unknown')}</span>
          <span class="chat-item-time">${time || ''}</span>
        </div>
        <div class="chat-item-preview">${esc(sub || '')}</div>
      </div>
      ${unread ? `<span class="unread-badge">${unread}</span>` : ''}
    </div>`;
}

function renderChatList() {
  if (activeTab !== 'chats') return;
  const q = $('#chatSearch').value.trim().toLowerCase();
  const sorted = [...chats].sort(
    (a, b) => new Date(b.lastMessage?.createdAt || b.updatedAt || 0) -
              new Date(a.lastMessage?.createdAt || a.updatedAt || 0)
  );

  $('#chatList').innerHTML = sorted
    .filter((c) => !q || (otherUser(c)?.fullName || '').toLowerCase().includes(q))
    .map((c) => {
      const u = otherUser(c) || {};
      const lm = c.lastMessage;
      let preview = '';
      if (lm) {
        const opened = E2EE()?.openMessage?.(lm, myId()) || lm;
        preview = E2EE()?.previewOf?.(opened) || opened.content || '';
      }
      return chatItemHtml({
        id: c.id,
        name: u.fullName,
        pic: mediaUrl(u.profilePicture),
        sub: preview,
        time: fmtTime(lm?.createdAt || c.updatedAt),
        unread: unreadFor(c),
        activeFlag: active?.type === 'chat' && active.data.id === c.id,
      });
    })
    .join('');

  document.querySelectorAll('#chatList .chat-item').forEach((el) =>
    el.addEventListener('click', () => openConversation('chat', el.dataset.id))
  );
}

/* ---------- groups ---------- */

async function loadGroups() {
  const data = await api('/groups');
  groups = data.groups || [];
  renderGroupList();
}

function renderGroupList() {
  if (activeTab !== 'groups') return;
  const q = $('#chatSearch').value.trim().toLowerCase();
  $('#groupList').innerHTML = groups
    .filter((g) => !q || (g.name || '').toLowerCase().includes(q))
    .map((g) => {
      const gid = g.id || g._id;
      return chatItemHtml({
        id: gid,
        name: g.name,
        pic: mediaUrl(g.groupPicture),
        sub: `${(g.members || []).length} members`,
        time: fmtTime(g.updatedAt),
        unread: 0,
        activeFlag: active?.type === 'group' && (active.data.id || active.data._id) === gid,
      });
    })
    .join('') || '<div style="padding:20px;color:#8696a0;text-align:center">No groups yet</div>';

  document.querySelectorAll('#groupList .chat-item').forEach((el) =>
    el.addEventListener('click', () => openConversation('group', el.dataset.id))
  );
}

/* ---------- channels ---------- */

async function loadChannels() {
  const data = await api('/channels');
  channels = data.channels || data.data || [];
  renderChannelList();
}

function renderChannelList() {
  if (activeTab !== 'channels') return;
  const q = $('#chatSearch').value.trim().toLowerCase();
  $('#channelList').innerHTML = channels
    .filter((c) => !q || (c.name || '').toLowerCase().includes(q))
    .map((c) => {
      const cid = c.id || c._id;
      return chatItemHtml({
        id: cid,
        name: c.name,
        pic: mediaUrl(c.avatar || c.channelPicture),
        sub: c.description || `${c.subscriberCount || 0} subscribers`,
        time: '',
        unread: 0,
        activeFlag: active?.type === 'channel' && (active.data.id || active.data._id) === cid,
      });
    })
    .join('') || '<div style="padding:20px;color:#8696a0;text-align:center">No channels</div>';

  document.querySelectorAll('#channelList .chat-item').forEach((el) =>
    el.addEventListener('click', () => openConversation('channel', el.dataset.id))
  );
}

/* ---------- conversation pane ---------- */

function setHeaderStatus() {
  const el = $('#chatStatus');
  if (active?.type === 'group') {
    el.textContent = `${(active.data.members || []).length} members`;
    el.classList.remove('online');
    return;
  }
  if (active?.type === 'channel') {
    el.textContent = `${active.data.subscriberCount || 0} subscribers`;
    el.classList.remove('online');
    return;
  }
  const chat = active.data;
  if (chat._online) {
    el.textContent = 'online';
    el.classList.add('online');
  } else {
    const u = otherUser(chat);
    el.textContent = u?.lastSeen ? `last seen ${new Date(u.lastSeen).toLocaleString()}` : '';
    el.classList.remove('online');
  }
}

async function openConversation(type, id) {
  let data;
  if (type === 'chat') data = chats.find((c) => c.id === id);
  else if (type === 'group') data = groups.find((g) => (g.id || g._id) === id);
  else data = channels.find((c) => (c.id || c._id) === id);
  if (!data) return;

  active = { type, data };
  $('#emptyState').classList.add('hidden');
  $('#chatPane').classList.remove('hidden');
  document.body.classList.add('chat-open');

  const isDm = type === 'chat';
  const canPostChannel = type === 'channel' && (
    data.canManage || data.isOwner || String(data.ownerId) === String(myId())
  );
  $('#voiceCallBtn').classList.toggle('hidden', !isDm);
  $('#videoCallBtn').classList.toggle('hidden', !isDm);
  $('#attachBtn').classList.toggle('hidden', type === 'channel' && !canPostChannel);
  $('#msgInput').classList.toggle('hidden', type === 'channel' && !canPostChannel);
  $('#sendBtn').classList.toggle('hidden', type === 'channel' && !canPostChannel);
  if (type === 'channel' && !canPostChannel) {
    $('#msgInput').placeholder = 'Only channel admins can post';
  } else {
    $('#msgInput').placeholder = 'Type a message';
  }

  if (type === 'chat') {
    const u = otherUser(data) || {};
    $('#chatName').textContent = u.fullName || 'Unknown';
    setAvatar($('#chatAvatar'), u);
  } else {
    const mark = (data.isVerified || data.isOfficial) ? ' ✓' : '';
    $('#chatName').textContent = `${data.name || 'Unnamed'}${mark}`;
    setAvatar($('#chatAvatar'), data);
  }
  setHeaderStatus();

  renderedIds.clear();
  $('#messages').innerHTML = '';

  if (type === 'chat') {
    joinActiveRoom();
    socket?.emit('mark-read', { chatId: data.id });
    let map = parseJsonField(data.unreadCount);
    map[myId()] = 0;
    data.unreadCount = map;
    const res = await api(`/chats/${data.id}/messages?limit=100`);
    (res.messages || []).forEach(appendMessage);
  } else if (type === 'group') {
    joinActiveRoom();
    const res = await api(`/groups/${data.id || data._id}/messages?limit=100`);
    (res.messages || []).forEach(appendMessage);
  } else if (type === 'channel') {
    const res = await api(`/channels/${data.id || data._id}/posts?limit=50`);
    (res.posts || []).forEach((p) =>
      appendMessage({
        id: p.id,
        senderId: '__channel__',
        content: p.content || p.title || '',
        messageType: p.mediaUrl ? 'image' : 'text',
        mediaUrl: p.mediaUrl,
        createdAt: p.publishedAt || p.createdAt,
      })
    );
  }
  renderChatList();
  renderGroupList();
  renderChannelList();
  scrollBottom();
}

/* ---------- message rendering ---------- */

const tickHtml = (status) => {
  if (status === 'read') return '<span class="ticks read">✓✓</span>';
  if (status === 'delivered') return '<span class="ticks">✓✓</span>';
  return '<span class="ticks">✓</span>';
};

function callLogHtml(m) {
  let info = {};
  try { info = JSON.parse(m.content); } catch { info = {}; }
  const icon = info.callType === 'video' ? '📹' : '📞';
  const missed = info.result === 'missed' || info.result === 'rejected';
  const label = missed
    ? (info.result === 'missed' ? 'Missed' : 'Declined')
    : `Call · ${fmtDuration(info.duration || 0)}`;
  return `<span class="call-log ${missed ? 'missed' : ''}">${icon} ${esc(label)}</span>`;
}

const fmtDuration = (secs) => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
};

function bubbleContent(m) {
  if (m.locked) {
    return `<span class="locked-msg">${esc(m.content || '🔒 Encrypted message')}</span>`;
  }
  if (m.messageType === 'call') return callLogHtml(m);
  const url = mediaUrl(m.mediaUrl);
  if (m.messageType === 'location') {
    const meta = m.mediaMetadata && typeof m.mediaMetadata === 'object' ? m.mediaMetadata : {};
    let loc = {};
    try { loc = JSON.parse(m.content || '{}'); } catch { loc = {}; }
    const lat = meta.latitude ?? loc.latitude;
    const lng = meta.longitude ?? loc.longitude;
    if (lat != null && lng != null) {
      return `<a class="file-link" href="https://maps.google.com/?q=${encodeURIComponent(lat)},${encodeURIComponent(lng)}" target="_blank">📍 Location</a>`;
    }
    return '📍 Location';
  }
  if (m.messageType === 'image' && url) {
    return `<img class="media" src="${esc(url)}" />${m.content ? esc(m.content) : ''}`;
  }
  if (m.messageType === 'video' && url) {
    return `<video class="media" controls src="${esc(url)}"></video>`;
  }
  if (m.messageType === 'audio' && url) {
    return `<audio class="media" controls src="${esc(url)}"></audio>`;
  }
  if (url && m.messageType && m.messageType !== 'text') {
    const name = m.mediaMetadata?.fileName || m.content || 'Attachment';
    return `<a class="file-link" href="${esc(url)}" target="_blank">📄 ${esc(name)}</a>`;
  }
  const text = String(m.content || '');
  if (E2EE()?.isEnvelope?.(text)) {
    return '<span class="locked-msg">🔒 Encrypted message</span>';
  }
  return esc(text);
}

function appendMessage(raw) {
  const m = E2EE()?.openMessage?.(raw, myId()) || raw;
  const id = m.id || m._id;
  if (!id || renderedIds.has(id)) return;
  renderedIds.add(id);

  const senderId = m.senderId || uid(m.sender);
  const mine = senderId === myId();
  const senderName = active?.type === 'group' && !mine
    ? `<div style="font-size:12px;color:#53bdeb;margin-bottom:2px">${esc(m.sender?.fullName || '')}</div>`
    : '';

  const div = document.createElement('div');
  div.className = `bubble ${mine ? 'out' : 'in'}${m.locked ? ' locked' : ''}`;
  div.dataset.mid = id;
  div.innerHTML = `
    ${senderName}
    ${bubbleContent(m)}
    <span class="meta">${fmtTime(m.createdAt)}${mine ? tickHtml(m.status) : ''}</span>`;
  $('#messages').appendChild(div);
  scrollBottom();
}

function updateTicks(messageId, status) {
  const el = document.querySelector(`.bubble[data-mid="${messageId}"] .ticks`);
  if (el) {
    el.textContent = status === 'sent' ? '✓' : '✓✓';
    el.classList.toggle('read', status === 'read');
  }
}

/* ---------- sending ---------- */

async function sealOutgoing(plaintext, messageType = 'text', extra = {}) {
  const packed = JSON.stringify({
    text: plaintext ?? '',
    messageType: messageType || 'text',
    mediaUrl: extra.mediaUrl || null,
    mediaMetadata: extra.mediaMetadata || null,
    duration: extra.duration || null,
    replyTo: extra.replyTo || null,
  });
  if (active?.type !== 'chat') return plaintext; // groups: server may accept plain for now
  const peer = otherUser(active.data) || {};
  const peerId = peer._id || peer.id;
  let peerKey = peer.e2eePublicKey;
  if (peerId && !peerKey) {
    try {
      const q = peer.alphaId || peer.username || peerId;
      const path = peer.alphaId
        ? `/users/search/by-alpha-id/${encodeURIComponent(peer.alphaId)}`
        : peer.username
          ? `/users/search/by-username/${encodeURIComponent(peer.username)}`
          : `/users/search?query=${encodeURIComponent(q)}`;
      const res = await api(path);
      peerKey = res?.user?.e2eePublicKey
        || res?.users?.[0]?.e2eePublicKey
        || null;
    } catch (e) {}
  }
  const my = E2EE()?.loadKeys?.() || E2EE()?.ensureKeys?.();
  const myIdVal = myId();
  if (!peerId || !peerKey || !my) {
    // Without phone-synced keys, do not invent a browser keypair.
    // Plaintext keeps the conversation usable until unlock completes.
    updateE2eeBanner();
    return plaintext;
  }
  const targets = [
    { id: peerId, publicKey: peerKey },
    { id: myIdVal, publicKey: my.publicKey },
  ];
  const envelope = E2EE().encryptFor(targets, packed);
  return envelope || plaintext;
}

async function sendText() {
  const input = $('#msgInput');
  const content = input.value.trim();
  if (!content || !active) return;
  if (active.type !== 'channel' && (!socket || !socketReady)) return;

  if (active.type === 'channel') {
    try {
      const cid = active.data.id || active.data._id;
      const res = await api(`/channels/${cid}/posts`, {
        method: 'POST',
        body: JSON.stringify({ content, postType: 'text' }),
      });
      if (!res.success) throw new Error(res.message || 'Could not post');
      appendMessage({
        id: res.post?.id || `tmp-${Date.now()}`,
        senderId: '__channel__',
        content,
        messageType: 'text',
        createdAt: Date.now(),
      });
      scrollBottom();
    } catch (e) {
      alert(e.message || 'Could not post to channel');
      return;
    }
  } else {
    const sealed = await sealOutgoing(content, 'text');
    if (active.type === 'chat') {
      socket.emit('send-message', { chatId: active.data.id, content: sealed, messageType: 'text' });
    } else if (active.type === 'group') {
      socket.emit('send-group-message', {
        groupId: active.data.id || active.data._id,
        content,
        messageType: 'text',
      });
    }
  }
  input.value = '';
  emitTyping(false);
}

function emitTyping(isTyping) {
  if (!socket || active?.type !== 'chat') return;
  if (isTyping === typingSent) return;
  typingSent = isTyping;
  socket.emit('typing', { chatId: active.data.id, isTyping });
}

const guessType = (mime = '') =>
  mime.startsWith('image/') ? 'image'
    : mime.startsWith('video/') ? 'video'
    : mime.startsWith('audio/') ? 'audio'
    : 'document';

async function sendFile(file) {
  if (!active) return;
  const fd = new FormData();
  fd.append('file', file);
  try {
    const res = await fetch(`${SERVER}/api/media/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}` },
      body: fd,
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message);
    const payload = { content: file.name, messageType: guessType(file.type), mediaUrl: data.url };
    if (active.type === 'chat') {
      socket.emit('send-message', { chatId: active.data.id, ...payload });
    } else if (active.type === 'group') {
      socket.emit('send-group-message', { groupId: active.data.id || active.data._id, ...payload });
    } else if (active.type === 'channel') {
      const cid = active.data.id || active.data._id;
      const posted = await api(`/channels/${cid}/posts`, {
        method: 'POST',
        body: JSON.stringify({
          content: file.name,
          mediaUrl: data.url,
          postType: guessType(file.type),
          mediaMetadata: { fileName: file.name },
        }),
      });
      if (!posted.success) throw new Error(posted.message || 'Could not post');
      appendMessage({
        id: posted.post?.id || `tmp-${Date.now()}`,
        senderId: '__channel__',
        content: file.name,
        messageType: guessType(file.type),
        mediaUrl: data.url,
        createdAt: Date.now(),
      });
      scrollBottom();
    }
  } catch (e) {
    alert(`Upload failed: ${e.message}`);
  }
}

/* ---------- new chat / group modals ---------- */

const openModal = (id) => $(`#${id}`).classList.remove('hidden');
const closeModal = (id) => $(`#${id}`).classList.add('hidden');

async function searchUsers(q) {
  if (!q.trim()) return null; // null = show recents instead of searching
  const data = await api(`/users/search?query=${encodeURIComponent(q)}`);
  return data.users || [];
}

// New-chat modal empty state: recent conversations first, then directory browse.
async function renderNewChatIdle(el) {
  const recent = [...chats]
    .sort((a, b) => new Date(b.lastMessage?.createdAt || b.updatedAt || 0) -
                   new Date(a.lastMessage?.createdAt || a.updatedAt || 0))
    .slice(0, 8)
    .map((c) => {
      const u = otherUser(c) || {};
      return { _id: uid(u), id: uid(u), fullName: u.fullName, username: u.username, mobileNumber: u.mobileNumber, profilePicture: u.profilePicture, _chatId: c.id };
    });
  const rows = recent.length
    ? recent
    : (await api('/users?limit=20').then((d) => d.users || []).catch(() => []));
  el.innerHTML = `
    <div class="modal-section-label">${recent.length ? 'Recent chats' : 'People on Vymera'}</div>
    ${rows.map((u) => `
      <div class="user-row" data-id="${esc(uid(u))}" data-chat="${esc(u._chatId || '')}">
        <div class="avatar" style="${avatarStyle(u.fullName)}">${esc(initials(u.fullName))}${mediaUrl(u.profilePicture) ? `<img src="${esc(mediaUrl(u.profilePicture))}" alt="" onerror="this.remove()"/>` : ''}</div>
        <div>
          <div class="user-row-name">${esc(u.fullName || 'User')}</div>
          <div class="user-row-sub">${esc(u.username ? '@' + u.username : u.mobileNumber || '')}</div>
        </div>
      </div>`).join('') || '<div class="modal-empty">No people yet — invite friends to Vymera</div>'}`;
  el.querySelectorAll('.user-row').forEach((row) =>
    row.addEventListener('click', () => {
      const chatId = row.dataset.chat;
      if (chatId) {
        closeModal('newChatModal');
        openConversation('chat', chatId);
        return;
      }
      const u = rows.find((x) => uid(x) === row.dataset.id);
      if (u) pickUserForChat(u);
    })
  );
}

function renderUserResults(el, users, onPick) {
  el.innerHTML = users.map((u) => `
    <div class="user-row" data-id="${esc(uid(u))}">
      <div class="avatar" style="${avatarStyle(u.fullName)}">${esc(initials(u.fullName))}${mediaUrl(u.profilePicture) ? `<img src="${esc(mediaUrl(u.profilePicture))}" alt="" onerror="this.remove()"/>` : ''}</div>
      <div>
        <div class="user-row-name">${esc(u.fullName || 'User')}</div>
        <div class="user-row-sub">${esc(u.username ? '@' + u.username : u.mobileNumber || '')}</div>
      </div>
    </div>`).join('') || '<div style="padding:12px;color:#8696a0">No users found</div>';
  el.querySelectorAll('.user-row').forEach((row) =>
    row.addEventListener('click', () => onPick(users.find((u) => uid(u) === row.dataset.id)))
  );
}

async function pickUserForChat(user) {
  closeModal('newChatModal');
  const data = await api('/chats', { method: 'POST', body: JSON.stringify({ userId: uid(user) }) });
  if (data.success && data.chat) {
    await loadChats();
    switchTab('chats');
    openConversation('chat', data.chat.id || data.chat._id);
  }
}

// --- new group ---
let groupPicked = [];

async function pickGroupMember(user) {
  const i = groupPicked.findIndex((u) => uid(u) === uid(user));
  if (i >= 0) groupPicked.splice(i, 1);
  else groupPicked.push(user);
  renderChips();
  markPickedGroupRows();
}

function renderChips() {
  $('#selectedMembers').innerHTML = groupPicked.map((u) => `
    <span class="chip">${esc(u.fullName || 'User')}
      <button data-id="${esc(uid(u))}">✕</button>
    </span>`).join('');
  document.querySelectorAll('#selectedMembers .chip button').forEach((b) =>
    b.addEventListener('click', () => {
      groupPicked = groupPicked.filter((u) => uid(u) !== b.dataset.id);
      renderChips();
    })
  );
}

async function createGroup() {
  const name = $('#groupNameInput').value.trim();
  if (!name) return;
  const data = await api('/groups', {
    method: 'POST',
    body: JSON.stringify({ name, memberIds: groupPicked.map(uid) }),
  });
  if (data.success) {
    closeModal('newGroupModal');
    groupPicked = [];
    $('#groupNameInput').value = '';
    await loadGroups();
    switchTab('groups');
    openConversation('group', data.group.id || data.group._id);
  }
}

/* ---------- calls (WebRTC, mirrors mobile protocol) ---------- */

const sendSignal = (signal) => {
  if (call && socket) {
    socket.emit('webrtc-signal', { callId: call.callId, userId: call.peerId, signal });
  }
};

function showCallOverlay() {
  const overlay = $('#callOverlay');
  overlay.classList.remove('hidden');
  $('#callName').textContent = call.peerName || 'Unknown';
  const badge = $('#callTypeBadge');
  if (badge) {
    badge.textContent = call.callType === 'video' ? 'Video call' : 'Voice call';
  }
  const av = $('#callAvatar');
  av.innerHTML = `${esc(initials(call.peerName))}${call.peerAvatar ? `<img src="${esc(mediaUrl(call.peerAvatar))}" alt="" onerror="this.remove()" />` : ''}`;
  av.style.cssText = avatarStyle(call.peerName);
}

function setCallStatus(t) { $('#callStatus').textContent = t; }

function setCallUi(state) {
  const overlay = $('#callOverlay');
  overlay?.classList.toggle('ringing', state === 'incoming' || state === 'outgoing');
  $('#incomingActions').classList.toggle('hidden', state !== 'incoming');
  $('#inCallActions').classList.toggle('hidden', state === 'incoming');
  const isVideo = call?.callType === 'video';
  $('#camBtn').classList.toggle('hidden', !isVideo);
  document.querySelector('.cam-label')?.classList.toggle('hidden', !isVideo);
}

function startCallTimer() {
  callStartTs = Date.now();
  clearInterval(callTimer);
  callTimer = setInterval(() => {
    const s = Math.floor((Date.now() - callStartTs) / 1000);
    $('#callTimer').textContent = fmtDuration(s);
  }, 1000);
}

async function setupPeer() {
  await ensureIceServers();
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot access the microphone/camera. Use Chrome or Edge over HTTPS.');
  }
  localStream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: call.callType === 'video' ? { width: 640, height: 480, frameRate: 24 } : false,
  });

  pc = new RTCPeerConnection(ICE_SERVERS);
  localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));

  pc.onicecandidate = (e) => {
    if (e.candidate) sendSignal({ type: 'candidate', candidate: e.candidate });
  };
  pc.ontrack = (e) => {
    remoteStream = e.streams[0];
    const rv = $('#remoteVideo');
    rv.srcObject = remoteStream;
    rv.classList.remove('hidden');
  };
  pc.oniceconnectionstatechange = () => {
    const state = pc.iceConnectionState;
    if (state === 'connected' || state === 'completed') {
      setCallStatus('Connected');
      if (!callTimer) startCallTimer();
    } else if (state === 'disconnected' || state === 'failed') {
      setCallStatus('Reconnecting…');
    }
  };

  const lv = $('#localVideo');
  if (call.callType === 'video') {
    lv.srcObject = localStream;
    lv.classList.remove('hidden');
  }
}

async function restartIce() {
  try {
    pc.restartIce();
    const offer = await pc.createOffer({ iceRestart: true });
    await pc.setLocalDescription(offer);
    sendSignal({ type: 'offer', sdp: offer.sdp });
  } catch (e) { /* keep call UI alive */ }
}

async function handleSignal(signal) {
  if (!pc || !signal) return;
  try {
    if (signal.type === 'offer') {
      if (signal.sdp && signal.sdp === lastRemoteSdp) {
        if (pc.signalingState === 'stable' && lastAnswerSdp) {
          sendSignal({ type: 'answer', sdp: lastAnswerSdp });
        }
        return;
      }
      lastRemoteSdp = signal.sdp;
      await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: signal.sdp }));
      hasRemoteDesc = true;
      for (const c of pendingCandidates) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingCandidates = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      lastAnswerSdp = pc.localDescription?.sdp || answer.sdp;
      sendSignal({ type: 'answer', sdp: lastAnswerSdp });
    } else if (signal.type === 'answer') {
      if (pc.signalingState !== 'have-local-offer') return;
      await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: signal.sdp }));
      hasRemoteDesc = true;
      for (const c of pendingCandidates) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingCandidates = [];
    } else if (signal.type === 'candidate' && signal.candidate) {
      const raw = signal.candidate.candidate ? signal.candidate : { candidate: signal.candidate };
      if (hasRemoteDesc) await pc.addIceCandidate(new RTCIceCandidate(raw)).catch(() => {});
      else pendingCandidates.push(raw);
    }
  } catch (e) {
    console.warn('signal error', e);
  }
}

async function flushSignals() {
  const queued = signalBuffer.splice(0);
  for (const signal of queued) await handleSignal(signal);
}

async function makeOffer() {
  if (!pc || offerSent) return;
  offerSent = true;
  const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
  await pc.setLocalDescription(offer);
  sendSignal({ type: 'offer', sdp: offer.sdp });
}

// --- outgoing ---
async function startCall(callType) {
  if (call || active?.type !== 'chat') return;
  if (!socket || !socketReady) {
    alert('Still connecting… try again in a moment.');
    return;
  }
  const peer = otherUser(active.data);
  if (!peer) return;
  const peerId = uid(peer);

  try {
    await ensureIceServers();
    const res = await api('/calls', {
      method: 'POST',
      body: JSON.stringify({ userId: peerId, callType }),
    });
    if (!res.success) throw new Error(res.message || 'Could not start call');

    call = {
      callId: res.call.id || res.call._id,
      peerId,
      peerName: peer.fullName,
      peerAvatar: peer.profilePicture,
      callType,
      isCaller: true,
    };

    showCallOverlay();
    setCallUi('outgoing');
    setCallStatus('Calling…');
    socket.emit('join-call', { callId: call.callId });
    socket.emit('initiate-call', { userId: peerId, callType, callId: call.callId });

    await setupPeer();
    await flushSignals();
    // Wait briefly for answer before first offer — mirrors WhatsApp: media
    // starts ringing first; offer is ready as soon as callee picks up.
    await makeOffer();
    clearInterval(replayTimer);
    replayTimer = setInterval(() => {
      if (!call?.isCaller || !pc || hasRemoteDesc) {
        clearInterval(replayTimer);
        return;
      }
      const sdp = pc.localDescription?.sdp;
      if (sdp) sendSignal({ type: 'offer', sdp });
    }, 1000);
    setCallStatus('Ringing…');

    // Ring timeout — caller side cancels if never answered
    ringTimeout = setTimeout(() => { if (!answered) endCall(); }, 45000);
  } catch (e) {
    const msg = e?.message || String(e);
    alert(msg.includes('Permission') || msg.includes('NotAllowed')
      ? 'Allow microphone/camera access in the browser, then try again.'
      : `Call failed: ${msg}`);
    teardownCall();
  }
}

// --- incoming ---
function onIncomingCall(data) {
  if (!data?.callId) return;
  // REST + socket may both deliver the same invite — ignore duplicates.
  if (call?.callId === data.callId) return;
  if (call) {
    socket.emit('reject-call', { callId: data.callId, userId: data.callerId, reason: 'busy' });
    return;
  }
  call = {
    callId: data.callId,
    peerId: data.callerId,
    peerName: data.callerName || 'Incoming call',
    peerAvatar: data.callerAvatar,
    callType: data.callType || 'audio',
    isCaller: false,
  };
  if (data.callId) socket?.emit('join-call', { callId: data.callId });
  showCallOverlay();
  setCallUi('incoming');
  setCallStatus(`Incoming ${call.callType === 'video' ? 'video' : 'voice'} call`);
  startRingtone();
  try {
    document.title = `📞 ${call.peerName} · Vymera`;
  } catch (e) {}
  // Bring tab attention like WhatsApp Web
  try {
    if (desktopAppInBackground()) {
      raiseDesktopOrBrowserNotification({
        kind: 'call',
        title: call.peerName,
        body: call.callType === 'video' ? 'Incoming video call' : 'Incoming voice call',
        tag: `call-${call.callId}`,
        conversation: null,
      });
    } else if (!window.vymeraDesktop && Notification && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  } catch (e) {}
}

async function acceptCall() {
  if (!call) return;
  stopRingtone();
  try {
    await ensureIceServers();
    await api(`/calls/${call.callId}/answer`, { method: 'POST' }).catch(() => {});
    socket.emit('join-call', { callId: call.callId });
    socket.emit('answer-call', { callId: call.callId, userId: call.peerId });
    setCallUi('incall');
    setCallStatus('Connecting…');
    await setupPeer();
    await flushSignals();
    socket.emit('call-media-ready', { callId: call.callId, userId: call.peerId });
    answered = true;
  } catch (e) {
    const msg = e?.message || String(e);
    alert(msg.includes('Permission') || msg.includes('NotAllowed')
      ? 'Allow microphone/camera access, then accept again.'
      : `Could not answer: ${msg}`);
    endCall();
  }
}

async function rejectCall() {
  if (!call) return;
  stopRingtone();
  await api(`/calls/${call.callId}/reject`, { method: 'POST' }).catch(() => {});
  socket.emit('reject-call', { callId: call.callId, userId: call.peerId });
  teardownCall();
}

// --- shared events ---
function onCallAnswered(data) {
  if (!call || data.callId !== call.callId) return;
  answered = true;
  clearTimeout(ringTimeout);
  stopRingtone();
  setCallUi('incall');
  setCallStatus('Connecting…');
  if (call.isCaller && pc) {
    if (!offerSent) makeOffer();
    else if (pc.localDescription?.sdp) sendSignal({ type: 'offer', sdp: pc.localDescription.sdp });
  }
}

function onCallRejected(data) {
  if (!call || data.callId !== call.callId) return;
  stopRingtone();
  setCallStatus(data.reason === 'busy' ? 'User busy' : 'Call declined');
  setTimeout(teardownCall, 1500);
}

function onCallEnded(data) {
  if (!call || data.callId !== call.callId) return;
  stopRingtone();
  teardownCall();
}

function onCallMediaReady(data) {
  if (!call || data.callId !== call.callId || !call.isCaller) return;
  if (pc?.localDescription?.sdp) {
    sendSignal({ type: 'offer', sdp: pc.localDescription.sdp });
  } else {
    makeOffer().catch(() => {});
  }
}

function onSignal(data) {
  if (!call || data.callId !== call.callId || !data.signal) return;
  const { signal } = data;
  if (signal.type === 'ready' || signal.type === 'ping') return;
  if (call.isCaller && signal.type === 'answer') {
    answered = true;
    clearTimeout(ringTimeout);
    setCallUi('incall');
    if (!hasRemoteDesc) setCallStatus('Connecting…');
  }
  if (!pc) {
    signalBuffer.push(signal);
    return;
  }
  handleSignal(signal);
}

async function endCall() {
  if (!call) return;
  const { callId, peerId } = call;
  socket?.emit('end-call', { callId, userId: peerId });
  await api(`/calls/${callId}/end`, { method: 'POST' }).catch(() => {});
  teardownCall();
}

function teardownCall() {
  stopRingtone();
  clearTimeout(ringTimeout);
  clearInterval(pingInterval);
  clearInterval(replayTimer);
  clearInterval(callTimer);
  signalBuffer = [];
  lastRemoteSdp = null;
  lastAnswerSdp = null;
  callTimer = null;
  callStartTs = null;
  pendingCandidates = [];
  hasRemoteDesc = false;
  offerSent = false;
  answered = false;
  try { localStream?.getTracks().forEach((t) => t.stop()); } catch {}
  try { pc?.close(); } catch {}
  pc = null;
  localStream = null;
  remoteStream = null;
  call = null;
  try { document.title = 'Vymera'; } catch (e) {}
  const overlay = $('#callOverlay');
  overlay?.classList.add('hidden');
  overlay?.classList.remove('ringing');
  $('#remoteVideo').srcObject = null;
  $('#localVideo').srcObject = null;
  $('#remoteVideo')?.classList.add('hidden');
  $('#localVideo')?.classList.add('hidden');
  $('#callTimer').textContent = '';
  $('#muteBtn')?.classList.remove('off');
  $('#camBtn')?.classList.remove('off');
}

/* ---------- boot / logout ---------- */

let callLogs = [];

async function loadCallLogs() {
  const data = await api('/calls?limit=50');
  callLogs = data.calls || [];
  renderCallLogs();
}

function renderCallLogs() {
  if (activeTab !== 'calls') return;
  const me = myId();
  const q = $('#chatSearch').value.trim().toLowerCase();
  $('#callList').innerHTML = callLogs
    .map((c) => {
      const peer = (c.callerId === me ? c.receiver : c.caller) || {};
      const name = peer.fullName || 'Call';
      if (q && !name.toLowerCase().includes(q)) return '';
      const kind = c.callType === 'video' ? 'video' : 'voice';
      const st = String(c.status || '').toLowerCase();
      const outgoing = c.callerId === me;
      let sub = `${outgoing ? 'Outgoing' : 'Incoming'} ${kind} call`;
      if (st === 'rejected') sub = `Declined ${kind} call`;
      else if (st === 'missed' || (!outgoing && (st === 'initiated' || st === 'ringing'))) sub = `Missed ${kind} call`;
      return chatItemHtml({
        id: c.id || c._id,
        name,
        pic: mediaUrl(peer.profilePicture),
        sub,
        time: fmtTime(c.createdAt),
        unread: 0,
        activeFlag: false,
      });
    })
    .filter(Boolean)
    .join('') || '<div style="padding:20px;color:#8696a0;text-align:center">No calls yet</div>';
}

const TAB_SEARCH_PLACEHOLDERS = {
  chats: 'Search chats',
  calls: 'Search calls',
  groups: 'Search groups',
  channels: 'Search channels',
};

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('#chatList').classList.toggle('hidden', tab !== 'chats');
  $('#callList').classList.toggle('hidden', tab !== 'calls');
  $('#groupList').classList.toggle('hidden', tab !== 'groups');
  $('#channelList')?.classList.toggle('hidden', tab !== 'channels');
  const search = $('#chatSearch');
  if (search) search.placeholder = TAB_SEARCH_PLACEHOLDERS[tab] || 'Search';
  $('#newChannelBtn')?.classList.toggle('hidden', tab !== 'channels');
  if (tab === 'calls') loadCallLogs().catch(console.error);
  if (tab === 'groups' && !groups.length) loadGroups().catch(console.error);
  if (tab === 'channels') loadChannels().catch(console.error);
}

function updateE2eeBanner() {
  const el = $('#e2eeBanner');
  if (!el) return;
  const ok = E2EE()?.hasKeys?.();
  el.classList.toggle('hidden', !!ok);
  if (!ok) {
    el.innerHTML = 'Unlocking encrypted chats… If this stays, on your phone open <b>Linked Devices → Unlock messages on computer</b> once, or re-scan the QR while this tab stays open.';
  }
}

function afterKeysUnlocked() {
  updateE2eeBanner();
  renderChatList();
  if (active) {
    const type = active.type;
    const id = active.data.id || active.data._id;
    renderedIds.clear();
    openConversation(type, id);
  }
}

async function syncE2eeKeys({ aggressive = false } = {}) {
  if (E2EE()?.hasKeys?.()) {
    updateE2eeBanner();
    return true;
  }
  // 1) Stored keys for this linked device (survives refresh).
  try {
    const stored = await api('/pairing/device-keys');
    if (stored?.e2ee?.publicKey && stored?.e2ee?.secretKey) {
      E2EE()?.saveKeys(stored.e2ee);
      afterKeysUnlocked();
      return true;
    }
  } catch (e) {}
  // 2) Fresh handoff from phone (QR approve or Unlock button).
  try {
    const res = await api('/pairing/e2ee-handoff');
    if (res?.e2ee?.publicKey && res?.e2ee?.secretKey) {
      E2EE()?.saveKeys(res.e2ee);
      afterKeysUnlocked();
      return true;
    }
  } catch (e) {}
  updateE2eeBanner();
  if (aggressive) {
    // Burst polls for ~45s after linking — phone handoff may land a moment later.
    let n = 0;
    const burst = setInterval(async () => {
      n += 1;
      const ok = await syncE2eeKeys({ aggressive: false });
      if (ok || n >= 30) clearInterval(burst);
    }, 1500);
  }
  return false;
}

async function pollE2eeHandoff() {
  await syncE2eeKeys({ aggressive: false });
}

/* ---------- Web Push (browser notifications via VAPID) ---------- */

const urlBase64ToUint8Array = (base64) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
};

const subscribeWebPush = async () => {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    if (!TOKEN) return;
    const reg = await navigator.serviceWorker.register('sw.js');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return;
    const { publicKey } = await api('/push/vapid-key');
    if (!publicKey) return;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    const json = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
    await api('/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: json }) });
  } catch (e) {
    console.warn('Web push subscribe failed:', e.message || e);
  }
};

function enterChat() {
  $('#pairView').classList.add('hidden');
  $('#chatView').classList.remove('hidden');
  $('#meName').textContent = ME.fullName || 'Me';
  setAvatar($('#meAvatar'), ME);
  updateE2eeBanner();
  subscribeWebPush();
  connectSocket().catch(console.error);
  loadChats().catch(console.error);
  loadCallLogs().catch(console.error);
  loadGroups().catch(console.error);
  loadChannels().catch(console.error);
  ensureIceServers().catch(() => {});
  // Auto unlock: device-keys + handoff (WhatsApp-like after QR / refresh).
  syncE2eeKeys({ aggressive: true });
  if (e2eePollTimer) clearInterval(e2eePollTimer);
  e2eePollTimer = setInterval(pollE2eeHandoff, 5000);
  // Fallback sync — keeps lists fresh even if the socket silently stalls.
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    if (!TOKEN) return;
    loadChats().catch(() => {});
    if (activeTab === 'groups') loadGroups().catch(() => {});
    if (activeTab === 'channels') loadChannels().catch(() => {});
    if (activeTab === 'calls') loadCallLogs().catch(() => {});
    if (!socketReady) refreshActiveMessages();
  }, 30000);
}

let loggingOut = false;
async function logout(opts = {}) {
  if (loggingOut) return;
  loggingOut = true;
  const token = TOKEN;
  const deviceId = deviceIdOf();
  stopHeartbeat();
  if (e2eePollTimer) {
    clearInterval(e2eePollTimer);
    e2eePollTimer = null;
  }
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  // Unlink this computer so the phone Linked devices list updates.
  if (!opts.skipServer && token && deviceId) {
    try {
      await fetch(`${SERVER}/api/users/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (e) {}
  }
  localStorage.removeItem(LS.token);
  localStorage.removeItem(LS.user);
  localStorage.removeItem(LS.deviceId);
  E2EE()?.clearKeys?.();
  TOKEN = null;
  ME = null;
  teardownCall();
  if (socket) {
    try { socket.removeAllListeners(); } catch (e) {}
    try { socket.disconnect(); } catch (e) {}
    socket = null;
  }
  location.reload();
}

function closeChatPane() {
  active = null;
  $('#chatPane').classList.add('hidden');
  $('#emptyState').classList.remove('hidden');
  document.body.classList.remove('chat-open');
  renderChatList();
  renderGroupList();
}

/* ---------- wire up ---------- */

$('#refreshQrBtn').addEventListener('click', startPairing);
$('#logoutBtn').addEventListener('click', logout);
$('#sendBtn').addEventListener('click', sendText);
$('#msgInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendText(); });
$('#msgInput').addEventListener('input', () => {
  emitTyping(true);
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => emitTyping(false), 2000);
});
$('#chatSearch').addEventListener('input', () => {
  renderChatList(); renderCallLogs(); renderGroupList(); renderChannelList();
});
$('#attachBtn').addEventListener('click', () => $('#fileInput').click());
$('#fileInput').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) sendFile(f);
  e.target.value = '';
});
$('#serverInput').addEventListener('change', startPairing);

document.querySelectorAll('.tab').forEach((t) =>
  t.addEventListener('click', () => switchTab(t.dataset.tab))
);

document.querySelectorAll('.modal-close').forEach((b) =>
  b.addEventListener('click', () => closeModal(b.dataset.close))
);
document.querySelectorAll('.modal').forEach((m) =>
  m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); })
);

$('#newChatBtn').addEventListener('click', () => {
  openModal('newChatModal');
  $('#userSearchInput').value = '';
  renderNewChatIdle($('#userResults'));
  setTimeout(() => $('#userSearchInput').focus(), 50);
});
$('#userSearchInput').addEventListener('input', async (e) => {
  const q = e.target.value;
  const users = await searchUsers(q);
  if (users === null) { renderNewChatIdle($('#userResults')); return; }
  renderUserResults($('#userResults'), users, pickUserForChat);
});

$('#newGroupBtn').addEventListener('click', () => {
  groupPicked = [];
  renderChips();
  $('#groupNameInput').value = '';
  $('#groupMemberSearch').value = '';
  $('#groupUserResults').innerHTML = '<div class="modal-empty">Search and tap a person to add them</div>';
  updateCreateGroupState();
  openModal('newGroupModal');
  setTimeout(() => $('#groupNameInput').focus(), 50);
});
$('#groupMemberSearch').addEventListener('input', async (e) => {
  const users = await searchUsers(e.target.value);
  if (users === null) {
    $('#groupUserResults').innerHTML = '<div class="modal-empty">Type a name or number to find people</div>';
    return;
  }
  renderUserResults($('#groupUserResults'), users, pickGroupMember);
  markPickedGroupRows();
});

function markPickedGroupRows() {
  document.querySelectorAll('#groupUserResults .user-row').forEach((row) => {
    const picked = groupPicked.some((u) => uid(u) === row.dataset.id);
    row.classList.toggle('picked', picked);
    row.querySelector('.user-row-name')?.insertAdjacentHTML(
      'beforeend',
      picked ? ' <span class="picked-tick">✓</span>' : ''
    );
  });
}
$('#createGroupBtn').addEventListener('click', createGroup);
$('#groupNameInput').addEventListener('input', updateCreateGroupState);

function updateCreateGroupState() {
  const btn = $('#createGroupBtn');
  if (btn) btn.disabled = !$('#groupNameInput').value.trim();
}

$('#newChannelBtn').addEventListener('click', () => {
  $('#channelNameInput').value = '';
  $('#channelDescInput').value = '';
  $('#channelPublicCheck').checked = true;
  openModal('newChannelModal');
  setTimeout(() => $('#channelNameInput').focus(), 50);
});
$('#createChannelBtn').addEventListener('click', async () => {
  const name = $('#channelNameInput').value.trim();
  if (!name) { $('#channelNameInput').focus(); return; }
  const btn = $('#createChannelBtn');
  btn.disabled = true;
  try {
    const data = await api('/channels', {
      method: 'POST',
      body: JSON.stringify({
        name,
        description: $('#channelDescInput').value.trim(),
        isPublic: $('#channelPublicCheck').checked,
      }),
    });
    if (!data.success) throw new Error(data.message || 'Failed to create channel');
    closeModal('newChannelModal');
    await loadChannels();
    switchTab('channels');
    const cid = data.channelId || data.channel?.id || data.channel?._id;
    if (cid) openConversation('channel', cid);
  } catch (e) {
    alert(e.message || 'Failed to create channel');
  } finally {
    btn.disabled = false;
  }
});

$('#voiceCallBtn').addEventListener('click', () => startCall('audio'));
$('#videoCallBtn').addEventListener('click', () => startCall('video'));
$('#acceptCallBtn').addEventListener('click', acceptCall);
$('#rejectCallBtn').addEventListener('click', rejectCall);
$('#endCallBtn').addEventListener('click', endCall);
$('#muteBtn').addEventListener('click', function () {
  const off = this.classList.toggle('off');
  localStream?.getAudioTracks().forEach((t) => (t.enabled = !off));
});
$('#camBtn').addEventListener('click', function () {
  const off = this.classList.toggle('off');
  localStream?.getVideoTracks().forEach((t) => (t.enabled = !off));
});

window.vymeraOpenConversation = (type, id) => {
  if (type && id) openConversation(type, id);
};

if (window.vymeraDesktop?.onActivate) {
  window.vymeraDesktop.onActivate((payload) => {
    window.focus();
    const conv = payload?.conversation;
    if (conv?.type && conv?.id) openConversation(conv.type, conv.id);
  });
}

// Resume an existing session, otherwise show the pairing QR.
if (TOKEN && ME) {
  enterChat();
} else {
  showPair();
}
