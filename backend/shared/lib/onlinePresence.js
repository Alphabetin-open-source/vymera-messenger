/**
 * Multi-device online presence: one user may have phone + web sockets.
 * Call / message events must fan out to every live socket.
 */
const onlineUsers = new Map(); // userId -> Set<socketId>
let ioRef = null;

const STALE_MS = 45000;

const setIo = (io) => {
  ioRef = io;
};

const addOnline = (userId, socketId) => {
  if (!userId || !socketId) return;
  let set = onlineUsers.get(userId);
  if (!set) {
    set = new Set();
    onlineUsers.set(userId, set);
  }
  set.add(socketId);
};

const removeOnline = (userId, socketId) => {
  if (!userId) return false;
  const set = onlineUsers.get(userId);
  if (!set) return false;
  set.delete(socketId);
  if (!set.size) {
    onlineUsers.delete(userId);
    return true; // fully offline
  }
  return false;
};

const socketIdsOf = (userId) => {
  const set = onlineUsers.get(userId);
  return set ? [...set] : [];
};

const getLiveSockets = (userId, { allowStale = false } = {}) => {
  if (!userId || !ioRef) return [];
  const out = [];
  for (const sid of socketIdsOf(userId)) {
    const sock = ioRef.sockets?.sockets?.get(sid);
    if (!sock || !sock.connected) {
      removeOnline(userId, sid);
      continue;
    }
    if (!allowStale && sock.lastBeat && Date.now() - sock.lastBeat > STALE_MS) continue;
    out.push(sock);
  }
  return out;
};

const getLiveSocket = (userId, opts = {}) => {
  const list = getLiveSockets(userId, opts);
  return list[0] || null;
};

const emitToUser = (userId, event, payload, opts = {}) => {
  const list = getLiveSockets(userId, { allowStale: opts.allowStale !== false });
  list.forEach((sock) => {
    if (opts.exceptId && sock.id === opts.exceptId) return;
    // Exact device match only — never deliver a targeted kick to other sessions.
    if (opts.deviceId && sock.deviceId !== opts.deviceId) return;
    sock.emit(event, payload);
  });
  return list.length;
};

/** Force one linked device (e.g. web) to sign out when removed from the phone. */
const emitToDevice = (userId, deviceId, event, payload) => {
  if (!userId || !deviceId) return 0;
  return emitToUser(userId, event, payload, { deviceId, allowStale: true });
};

const dropOnline = (userId) => {
  onlineUsers.delete(userId);
};

const isAnyOnline = (userId) => socketIdsOf(userId).length > 0;

module.exports = {
  STALE_MS,
  setIo,
  addOnline,
  removeOnline,
  socketIdsOf,
  getLiveSockets,
  getLiveSocket,
  emitToUser,
  emitToDevice,
  dropOnline,
  isAnyOnline,
  onlineUsers,
};
