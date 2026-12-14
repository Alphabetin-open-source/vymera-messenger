const parseJson = (value, fallback) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const stringifyJson = (value) => JSON.stringify(value ?? []);

const getUserId = (user) => user?.id || user?._id;

const formatUser = (user) => {
  if (!user) return null;
  const { otpCode, otpExpiresAt, otpAttempts, otpBlockedUntil, securityPin, password, tokenEpoch, ...safe } = user;
  safe.isOnline = user.isOnline === true || user.isOnline === 1 || user.isOnline === '1';
  safe.lastSeen = toIso(user.lastSeen);
  return { ...safe, _id: user.id };
};

// Group member variant: unlike WhatsApp, Vymera never exposes members'
// phone numbers to each other — only names/usernames are shared.
const formatGroupMember = (user) => {
  const u = formatUser(user);
  if (!u) return null;
  delete u.mobileNumber;
  delete u.countryCode;
  return u;
};

// SQLite returns "YYYY-MM-DD HH:MM:SS" (UTC) which Hermes/JSC cannot parse;
// normalize to ISO-8601 so clients can call new Date() safely.
const toIso = (v) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(v)
    ? v.replace(' ', 'T') + 'Z'
    : v;

const formatMessage = (message, sender = null) => {
  if (!message) return null;
  const formatted = {
    ...message,
    _id: message.id,
    reactions: parseJson(message.reactions, []),
    mediaMetadata: parseJson(message.mediaMetadata, null),
    createdAt: toIso(message.createdAt),
    updatedAt: toIso(message.updatedAt),
    editedAt: toIso(message.editedAt),
  };
  if (sender || message.sender) {
    formatted.sender = formatUser(sender || message.sender);
  }
  return formatted;
};

const visibleTo = (user, viewerId) => {
  const formatted = formatUser(user);
  if (!formatted || formatted._id === viewerId) return formatted;
  if (formatted.profilePhotoPrivacy === 'nobody') formatted.profilePicture = null;
  if (formatted.statusMessagePrivacy === 'nobody') {
    formatted.bio = null;
    formatted.statusMessage = null;
  }
  if (formatted.lastSeenPrivacy === 'nobody') {
    formatted.lastSeen = null;
    formatted.isOnline = false;
  }
  return formatted;
};

const formatChat = (chat, currentUserId) => {
  const unreadMap = parseJson(chat.unreadCount, {});
  const participants = [chat.sender, chat.receiver].filter(Boolean).map((user) => visibleTo(user, currentUserId));
  const lastMsg = chat.messages?.[0] || null;
  // Per-user pin/mute/archive/favorite live in memberPrefs so one side
  // cannot force those flags onto the other person.
  const prefsMap = parseJson(chat.memberPrefs, {});
  const mine = (currentUserId && prefsMap[currentUserId]) || {};
  const legacyPinned = !!(chat.isPinned && chat.isPinned !== '0' && chat.isPinned !== 0);
  const legacyMuted = !!(chat.isMuted && chat.isMuted !== '0' && chat.isMuted !== 0);
  const legacyArchived = !!(chat.isArchived && chat.isArchived !== '0' && chat.isArchived !== 0);

  return {
    ...chat,
    _id: chat.id,
    participants,
    unreadCount: unreadMap,
    lastMessage: lastMsg ? formatMessage(lastMsg, lastMsg.sender) : null,
    unreadForUser: unreadMap[currentUserId] || 0,
    isPinned: mine.isPinned != null ? !!mine.isPinned : legacyPinned,
    isMuted: mine.isMuted != null ? !!mine.isMuted : legacyMuted,
    isArchived: mine.isArchived != null ? !!mine.isArchived : legacyArchived,
    isFavorite: !!mine.isFavorite,
    mutedUntil: mine.mutedUntil || chat.mutedUntil || null,
  };
};

const formatGroup = (group, memberUsers = []) => {
  const admins = parseJson(group.admins, []);
  const members = parseJson(group.members, []);
  const permissions = parseJson(group.permissions, {
    whoCanSendMessages: 'everyone',
    whoCanEditGroupInfo: 'admins',
    whoCanAddMembers: 'admins',
  });

  const inviteCode = group.inviteCode || null;
  const publicBase = (process.env.PUBLIC_WEB_BASE || 'https://api.vymera.app').replace(/\/$/, '');
  return {
    ...group,
    _id: group.id,
    admins,
    members,
    permissions,
    owner: group.ownerId,
    inviteCode,
    inviteUrl: inviteCode ? `${publicBase}/g/${inviteCode}` : null,
    memberUsers: memberUsers.length ? memberUsers.map(formatGroupMember) : undefined,
  };
};

const formatCall = (call) => {
  if (!call) return null;
  return {
    ...call,
    _id: call.id,
    caller: formatUser(call.caller),
    receiver: formatUser(call.receiver),
    participants: (call.participantUsers && call.participantUsers.length
      ? call.participantUsers
      : [call.caller, call.receiver].filter(Boolean)
    ).map(formatUser),
  };
};

const addMongoId = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map(addMongoId);

  const result = { ...obj };
  if (result.id && !result._id) {
    result._id = result.id;
  }
  for (const key of Object.keys(result)) {
    if (result[key] && typeof result[key] === 'object') {
      result[key] = addMongoId(result[key]);
    }
  }
  return result;
};

const logSecurityEvent = async (pool, userId, action, details = null, req = null) => {
  try {
    const logId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO security_logs (id, userId, action, details, ipAddress, userAgent) VALUES (?, ?, ?, ?, ?, ?)',
      [logId, userId, action, details ? JSON.stringify(details) : null, req?.ip || null, req?.headers?.['user-agent'] || null]
    );
  } catch (err) {
    console.error('Security log error:', err);
  }
};

const isGroupAdmin = (group, userId) => {
  const admins = parseJson(group.admins, []);
  return group.ownerId === userId || admins.includes(userId);
};

const isGroupMember = (group, userId) => {
  const members = parseJson(group.members, []);
  return members.includes(userId);
};

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === 'alpha-chatroom-dev-secret') {
    throw new Error('JWT_SECRET must be set to a private value');
  }
  return secret;
};

module.exports = {
  parseJson,
  stringifyJson,
  getUserId,
  formatUser,
  formatGroupMember,
  formatMessage,
  formatChat,
  formatGroup,
  formatCall,
  addMongoId,
  logSecurityEvent,
  isGroupAdmin,
  isGroupMember,
  getJwtSecret,
};
