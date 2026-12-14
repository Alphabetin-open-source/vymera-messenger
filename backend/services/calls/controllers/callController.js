const pool = require('../../../shared/db/connection');
const { formatCall, parseJson, formatMessage } = require('../../../shared/lib/helpers');
const livekitService = require('../services/livekitService');
const { emitToUser } = require('../../../socket/socketHandlers');
const { sealEphemeral } = require('../../../shared/lib/e2eeBox');

// Insert a WhatsApp-style call log entry into the 1:1 chat between the
// two users (creates the chat if needed) and push it over sockets so it
// appears live. result: 'ended' | 'missed' | 'rejected'
const logCallToChat = async (req, call, result, duration) => {
  try {
    const { callerId, receiverId, callType } = call;
    if (!callerId || !receiverId || callerId === receiverId) return;

    const [chats] = await pool.execute(
      'SELECT * FROM chats WHERE (senderId = ? AND receiverId = ?) OR (senderId = ? AND receiverId = ?)',
      [callerId, receiverId, receiverId, callerId]
    );
    let chatId = chats[0]?.id;
    if (!chatId) {
      chatId = require('uuid').v4();
      await pool.execute(
        'INSERT INTO chats (id, senderId, receiverId) VALUES (?, ?, ?)',
        [chatId, callerId, receiverId]
      );
    }

    const content = JSON.stringify({ callType, result, duration: duration || 0 });
    const messageId = require('uuid').v4();
    // Seal for BOTH peers so the call log shows in each chat history
    // (WhatsApp-style missed/ended call rows on both phones).
    let stored = null;
    try {
      const [keyRows] = await pool.execute(
        'SELECT id, e2eePublicKey FROM users WHERE id IN (?, ?)',
        [callerId, receiverId]
      );
      const recipients = (keyRows || [])
        .filter((r) => r.e2eePublicKey)
        .map((r) => ({ id: r.id, publicKey: r.e2eePublicKey }));
      if (recipients.length) stored = sealEphemeral(recipients, content);
    } catch (e) {}
    // Fallback plaintext so a phone without keys still gets the log row.
    if (!stored) stored = content;
    await pool.execute(
      "INSERT INTO messages (id, chatId, senderId, content, messageType, status) VALUES (?, ?, ?, ?, 'call', 'sent')",
      [messageId, chatId, callerId, stored]
    );

    await pool.execute(
      'UPDATE chats SET updatedAt = NOW(), lastMessageAt = NOW() WHERE id = ?',
      [chatId]
    );

    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [callerId]);
    const formatted = formatMessage({ ...messages[0], sender: senders[0], content });

    const io = req.app.get('io');
    if (io) {
      io.to(`chat:${chatId}`).emit('new-message', { chatId, message: formatted });
      [callerId, receiverId].forEach((uid) => {
        emitToUser(uid, 'new-message', { chatId, message: formatted }, { allowStale: true });
      });
    }
  } catch (e) {
    console.error('logCallToChat failed:', e.message);
  }
};

exports.initiateCall = async (req, res) => {
  try {
    const { userId, callType } = req.body;

    if (!userId || !callType) {
      return res.status(400).json({ success: false, message: 'User ID and call type are required' });
    }
    const { eitherBlocked } = require('../../../shared/lib/accountSafety');
    if (await eitherBlocked(req.user.id, userId)) {
      return res.status(403).json({ success: false, message: 'You cannot call this user' });
    }

    const callId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO calls (id, callerId, receiverId, callType, callMode, status) VALUES (?, ?, ?, ?, ?, ?)',
      [callId, req.user.id, userId, callType, 'one-to-one', 'initiated']
    );

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.receiverId]);
    call.caller = callers[0];
    call.receiver = receivers[0];

    // Fan out from REST too — web/phone both ring even if the caller's
    // socket `initiate-call` is delayed or dropped after reconnect.
    try {
      const invitedAt = Date.now();
      emitToUser(userId, 'incoming-call', {
        callerId: req.user.id,
        callerName: req.user.fullName || callers[0]?.fullName || null,
        callerAvatar: req.user.profilePicture || callers[0]?.profilePicture || null,
        callType,
        callId,
        createdAt: invitedAt,
      }, { allowStale: true });
    } catch (e) {}

    res.json({ success: true, call: formatCall(call) });
  } catch (error) {
    console.error('Initiate call error:', error);
    res.status(500).json({ success: false, message: 'Failed to initiate call' });
  }
};

exports.answerCall = async (req, res) => {
  try {
    const { callId } = req.params;

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    if (!call) {
      return res.status(404).json({ success: false, message: 'Call not found' });
    }

    await pool.execute('UPDATE calls SET status = ?, startedAt = NOW() WHERE id = ?', ['connected', callId]);

    try {
      const io = req.app.get('io');
      emitToUser(call.callerId, 'call-answered', { callId }, { allowStale: true });
      if (io && callId) io.to(`call:${callId}`).emit('call-answered', { callId });
    } catch (e) {}

    const [updatedCalls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const updatedCall = updatedCalls[0];
    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.receiverId]);
    updatedCall.caller = callers[0];
    updatedCall.receiver = receivers[0];

    res.json({ success: true, message: 'Call answered successfully', call: formatCall(updatedCall) });
  } catch (error) {
    console.error('Answer call error:', error);
    res.status(500).json({ success: false, message: 'Failed to answer call' });
  }
};

exports.rejectCall = async (req, res) => {
  try {
    const { callId } = req.params;

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    if (!call) {
      return res.status(404).json({ success: false, message: 'Call not found' });
    }

    await pool.execute('UPDATE calls SET status = ?, endedAt = NOW() WHERE id = ?', ['rejected', callId]);
    try {
      const io = req.app.get('io');
      const reason = req.body?.reason === 'busy' ? 'busy' : 'declined';
      emitToUser(call.callerId, 'call-rejected', { callId, reason }, { allowStale: true });
      if (io && callId) io.to(`call:${callId}`).emit('call-rejected', { callId, reason });
    } catch (e) {}
    try {
      const { dropCallAlerts } = require('../../../shared/lib/alertQueue');
      await dropCallAlerts(call.callerId, callId);
      await dropCallAlerts(call.receiverId, callId);
    } catch (e) {}
    logCallToChat(req, call, 'rejected', 0);

    const [updatedCalls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const updatedCall = updatedCalls[0];
    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.receiverId]);
    updatedCall.caller = callers[0];
    updatedCall.receiver = receivers[0];

    res.json({ success: true, message: 'Call rejected successfully', call: formatCall(updatedCall) });
  } catch (error) {
    console.error('Reject call error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject call' });
  }
};

exports.endCall = async (req, res) => {
  try {
    const { callId } = req.params;

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    if (!call) {
      return res.status(404).json({ success: false, message: 'Call not found' });
    }

    const endedAt = new Date();
    let duration = 0;
    if (call.startedAt) {
      duration = Math.floor((endedAt - new Date(call.startedAt)) / 1000);
    }

    await pool.execute('UPDATE calls SET status = ?, endedAt = ?, duration = ? WHERE id = ?', ['ended', endedAt, duration, callId]);
    // Never connected (caller cancelled while ringing) = missed call.
    logCallToChat(req, call, call.startedAt ? 'ended' : 'missed', duration);

    // Always fan out hang-up — callee IncomingCall can miss the socket-only
    // end-call if they never joined the call room.
    try {
      const io = req.app.get('io');
      const payload = { callId, reason: call.startedAt ? 'ended' : 'missed' };
      emitToUser(call.callerId, 'call-ended', payload, { allowStale: true });
      emitToUser(call.receiverId, 'call-ended', payload, { allowStale: true });
      if (io && callId) io.to(`call:${callId}`).emit('call-ended', payload);
    } catch (e) {}
    try {
      const { dropCallAlerts } = require('../../../shared/lib/alertQueue');
      await dropCallAlerts(call.callerId, callId);
      await dropCallAlerts(call.receiverId, callId);
    } catch (e) {}

    const [updatedCalls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const updatedCall = updatedCalls[0];
    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.receiverId]);
    updatedCall.caller = callers[0];
    updatedCall.receiver = receivers[0];

    res.json({ success: true, message: 'Call ended successfully', call: formatCall(updatedCall) });
  } catch (error) {
    console.error('End call error:', error);
    res.status(500).json({ success: false, message: 'Failed to end call' });
  }
};

exports.getCall = async (req, res) => {
  try {
    const { callId } = req.params;
    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];

    if (!call) {
      return res.status(404).json({ success: false, message: 'Call not found' });
    }

    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.receiverId]);
    call.caller = callers[0];
    call.receiver = receivers[0];

    res.json({ success: true, call: formatCall(call) });
  } catch (error) {
    console.error('Get call error:', error);
    res.status(500).json({ success: false, message: 'Failed to get call' });
  }
};

exports.getCallHistory = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;

    const offset = (page - 1) * limit;
    await ensureParticipantsColumn();
    // Unanswered rings older than two minutes are missed calls, so they
    // show in history instead of staying "live" forever.
    try {
      await pool.execute(
        `UPDATE calls SET status = 'missed'
         WHERE status IN ('initiated', 'ringing')
         AND createdAt < datetime('now', '-2 minutes')`
      );
    } catch (e) {}
    const [calls] = await pool.execute(
      `SELECT * FROM calls WHERE (callerId = ? OR receiverId = ? OR (participants IS NOT NULL AND participants LIKE ?))
       ORDER BY createdAt DESC LIMIT ? OFFSET ?`,
      [req.user.id, req.user.id, `%${req.user.id}%`, limit, offset]
    );

    const [totalResult] = await pool.execute(
      'SELECT COUNT(*) as total FROM calls WHERE callerId = ? OR receiverId = ?',
      [req.user.id, req.user.id]
    );
    const total = totalResult[0].total;

    const callsWithUsers = await Promise.all(
      calls.map(async (call) => {
        const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.callerId]);
        const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.receiverId]);
        const ids = parseJson(call.participants, []);
        const participantUsers = ids.length ? await loadUsers(ids) : undefined;
        return { ...call, caller: callers[0], receiver: receivers[0], participantUsers };
      })
    );

    res.json({
      success: true,
      calls: callsWithUsers.map(formatCall),
      hasMore: page * limit < total,
    });
  } catch (error) {
    console.error('Get call history error:', error);
    res.status(500).json({ success: false, message: 'Failed to get call history' });
  }
};

exports.sendSignal = async (req, res) => {
  res.json({ success: true, message: 'Signal sent successfully' });
};

// Free-tier group call limit: calls auto-disconnect after 30 minutes
// (the paid tier will lift this). Tracked in memory per callId.
const GROUP_CALL_LIMIT_MS = 30 * 60 * 1000;
const activeGroupCalls = new Map(); // callId -> { roomName, endsAt, timer, groupId }

const endGroupCall = async (io, callId) => {
  const info = activeGroupCalls.get(callId);
  if (!info) return;
  activeGroupCalls.delete(callId);
  try {
    await pool.execute(
      "UPDATE calls SET status = 'ended', endedAt = NOW(), duration = ? WHERE id = ?",
      [Math.floor(GROUP_CALL_LIMIT_MS / 1000), callId]
    );
  } catch (e) {}
  if (io && info.groupId) {
    io.to(`group:${info.groupId}`).emit('group-call-ended', {
      callId,
      groupId: info.groupId,
      reason: 'time-limit',
    });
  }
};

async function ensureParticipantsColumn() {
  try {
    await pool.execute('ALTER TABLE calls ADD COLUMN participants TEXT NULL');
  } catch (e) {}
}

async function loadUsers(ids) {
  const people = [];
  for (const id of ids) {
    const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [id]);
    if (rows[0]) people.push(rows[0]);
  }
  return people;
}

exports.startConference = async (req, res) => {
  try {
    await ensureParticipantsColumn();
    const io = req.app.get('io');
    const { callType = 'audio', userIds = [], fromCallId, callId } = req.body;
    const me = req.user.id;

    if (callId) {
      const [existing] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
      const call = existing[0];
      if (!call || call.status === 'ended') {
        return res.status(404).json({ success: false, message: 'That call is not active.' });
      }
      const current = parseJson(call.participants, [call.callerId, call.receiverId]);
      const addId = (userIds || []).find((id) => id && !current.includes(id));
      if (!addId) {
        return res.status(400).json({ success: false, message: 'Choose someone who is not already in the call.' });
      }
      current.push(addId);
      await pool.execute('UPDATE calls SET participants = ? WHERE id = ?', [JSON.stringify(current), callId]);
      const people = await loadUsers(current);
      const added = people.find((p) => p.id === addId);
      const info = activeGroupCalls.get(callId);
      if (!info?.roomName) {
        return res.status(503).json({
          success: false,
          message: 'Group calling is temporarily unavailable. Try again in a moment.',
        });
      }
      const payload = {
        callId,
        callType: call.callType,
        callerId: me,
        callerName: req.user.fullName,
        endsAt: info?.endsAt || null,
        names: people.map((p) => p.fullName).filter(Boolean),
      };
      emitToUser(addId, 'conference-invite', payload, { allowStale: true });
      return res.json({ success: true, added: true, callId, name: added?.fullName || 'Contact' });
    }

    const ids = [...new Set([me, ...userIds].filter(Boolean))];
    if (ids.length < 2) {
      return res.status(400).json({ success: false, message: 'Choose someone to add.' });
    }
    const newCallId = require('uuid').v4();
    const other = ids.find((id) => id !== me) || me;
    await pool.execute(
      'INSERT INTO calls (id, callerId, receiverId, callType, callMode, status, participants) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newCallId, me, other, callType, 'group', 'initiated', JSON.stringify(ids)]
    );
    const roomName = `gcall-${newCallId}`;
    const endsAt = Date.now() + GROUP_CALL_LIMIT_MS;
    // LiveKit must succeed before we end the 1:1 — otherwise Add-call
    // killed the active call while the group room never came up.
    try {
      await livekitService.createRoom(roomName, { emptyTimeout: 600, maxParticipants: 8 });
    } catch (e) {
      console.warn('LiveKit room create failed:', e.message);
      try {
        await pool.execute('DELETE FROM calls WHERE id = ?', [newCallId]);
      } catch (err) {}
      return res.status(503).json({
        success: false,
        message: 'Group calling is temporarily unavailable. Your current call was kept open.',
      });
    }
    const timer = setTimeout(() => endGroupCall(io, newCallId), GROUP_CALL_LIMIT_MS);
    timer.unref?.();
    activeGroupCalls.set(newCallId, { roomName, endsAt, timer, groupId: null });

    const people = await loadUsers(ids);
    const payloadBase = {
      callId: newCallId,
      callType,
      callerId: me,
      callerName: req.user.fullName,
      fromCallId: fromCallId || null,
      endsAt,
      names: people.map((p) => p.fullName).filter(Boolean),
    };
    // Invite first (WhatsApp-style merge) — then mark the 1:1 as merged.
    // Never emit call-ended here; that dropped the other phone mid-add.
    ids.forEach((uid) => {
      if (uid === me) return;
      emitToUser(uid, 'conference-invite', payloadBase, { allowStale: true });
    });
    if (io && fromCallId) io.to(`call:${fromCallId}`).emit('conference-invite', payloadBase);
    if (fromCallId) {
      await pool.execute(
        "UPDATE calls SET status = 'ended', endedAt = NOW() WHERE id = ? AND status <> 'ended'",
        [fromCallId]
      );
    }

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [newCallId]);
    const call = calls[0];
    call.caller = people.find((p) => p.id === call.callerId);
    call.receiver = people.find((p) => p.id === call.receiverId);
    call.participantUsers = people;
    res.json({
      success: true,
      call: formatCall(call),
      endsAt,
      names: payloadBase.names,
    });
  } catch (error) {
    console.error('Start conference error:', error);
    res.status(500).json({ success: false, message: 'Could not add this person to the call.' });
  }
};

exports.initiateGroupCall = async (req, res) => {
  try {
    const { groupId, callType } = req.body;

    const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
    const group = groups[0];
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const members = parseJson(group.members, []);
    const receiverId = members.find((id) => id !== req.user.id) || req.user.id;

    const callId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO calls (id, callerId, receiverId, groupId, callType, callMode, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [callId, req.user.id, receiverId, groupId, callType, 'group', 'initiated']
    );

    // LiveKit room + 30-minute auto-disconnect timer.
    const roomName = `gcall-${callId}`;
    const endsAt = Date.now() + GROUP_CALL_LIMIT_MS;
    const io = req.app.get('io');
    const timer = setTimeout(() => endGroupCall(io, callId), GROUP_CALL_LIMIT_MS);
    timer.unref?.();
    activeGroupCalls.set(callId, { roomName, endsAt, timer, groupId });

    try {
      await livekitService.createRoom(roomName, { emptyTimeout: 600 });
    } catch (e) {
      console.warn('LiveKit room create failed (continuing):', e.message);
    }

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.receiverId]);
    call.caller = callers[0];
    call.receiver = receivers[0];

    // Tell the group a call started so members can join from the banner.
    if (io) {
      io.to(`group:${groupId}`).emit('group-call-started', {
        callId,
        groupId,
        callType,
        callerName: call.caller?.fullName || 'Someone',
        endsAt,
      });
    }

    res.json({
      success: true,
      call: formatCall(call),
      roomName,
      endsAt,
      limitMinutes: GROUP_CALL_LIMIT_MS / 60000,
      joinLink: `vymera://groupcall/${callId}`,
    });
  } catch (error) {
    console.error('Initiate group call error:', error);
    res.status(500).json({ success: false, message: 'Failed to initiate group call' });
  }
};

exports.joinGroupCall = async (req, res) => {
  try {
    const { callId } = req.params;

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    if (!call) {
      return res.status(404).json({ success: false, message: 'Call not found' });
    }

    // Must be a group member to join (link sharing stays inside the group).
    if (call.groupId) {
      const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [call.groupId]);
      const members = parseJson(groups[0]?.members, []);
      if (!members.includes(req.user.id)) {
        return res.status(403).json({ success: false, message: 'Only group members can join this call' });
      }
    } else if (call.participants) {
      const allowed = parseJson(call.participants, []);
      if (allowed.length && !allowed.includes(req.user.id)) {
        return res.status(403).json({ success: false, message: 'You are not in this call.' });
      }
    }

    const info = activeGroupCalls.get(callId);
    const endsAt = info?.endsAt || (call.startedAt ? new Date(call.startedAt).getTime() + GROUP_CALL_LIMIT_MS : null);
    if (call.status === 'ended' || (endsAt && Date.now() > endsAt)) {
      return res.status(410).json({
        success: false,
        message: 'This call has ended (30-minute limit reached). Start a new call.',
      });
    }

    await pool.execute(
      "UPDATE calls SET status = ?, startedAt = COALESCE(startedAt, NOW()) WHERE id = ?",
      ['connected', callId]
    );

    // LiveKit join credentials for the mobile client.
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const roomName = info?.roomName || `gcall-${callId}`;
    let livekit = null;
    try {
      livekit = {
        url: process.env.LIVEKIT_URL || 'http://localhost:7350',
        roomName,
        token: livekitService.createAccessToken(String(req.user.id), users[0]?.fullName || 'User', roomName),
      };
    } catch (e) {
      console.warn('LiveKit token failed:', e.message);
    }

    const [updatedCalls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const updatedCall = updatedCalls[0];
    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedCall.receiverId]);
    updatedCall.caller = callers[0];
    updatedCall.receiver = receivers[0];

    res.json({
      success: true,
      message: 'Joined group call successfully',
      call: formatCall(updatedCall),
      livekit,
      endsAt,
      limitMinutes: GROUP_CALL_LIMIT_MS / 60000,
    });
  } catch (error) {
    console.error('Join group call error:', error);
    res.status(500).json({ success: false, message: 'Failed to join group call' });
  }
};

// Public shareable info for the call link (group members only can join).
exports.getGroupCallLink = async (req, res) => {
  try {
    const { callId } = req.params;
    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    if (!call || call.callMode !== 'group') {
      return res.status(404).json({ success: false, message: 'Call not found' });
    }
    const info = activeGroupCalls.get(callId);
    const endsAt = info?.endsAt || (call.startedAt ? new Date(call.startedAt).getTime() + GROUP_CALL_LIMIT_MS : null);
    res.json({
      success: true,
      joinLink: `vymera://groupcall/${callId}`,
      status: call.status,
      callType: call.callType,
      groupId: call.groupId,
      endsAt,
      limitMinutes: GROUP_CALL_LIMIT_MS / 60000,
    });
  } catch (error) {
    console.error('Group call link error:', error);
    res.status(500).json({ success: false, message: 'Failed to get call link' });
  }
};

exports.leaveGroupCall = async (req, res) => {
  try {
    const { callId } = req.params;

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    if (!call) {
      return res.status(404).json({ success: false, message: 'Call not found' });
    }

    if (call.callerId === req.user.id) {
      const endedAt = new Date();
      let duration = 0;
      if (call.startedAt) {
        duration = Math.floor((endedAt - new Date(call.startedAt)) / 1000);
      }

      await pool.execute('UPDATE calls SET status = ?, endedAt = ?, duration = ? WHERE id = ?', ['ended', endedAt, duration, callId]);
    }

    res.json({ success: true, message: 'Left group call successfully' });
  } catch (error) {
    console.error('Leave group call error:', error);
    res.status(500).json({ success: false, message: 'Failed to leave group call' });
  }
};

exports.startCallRecording = async (req, res) => {
  try {
    const { callId } = req.params;
    const { quality } = req.body; // 'SD', 'HD', '4K'

    await pool.execute(
      'UPDATE calls SET recorded = true, quality = ? WHERE id = ?',
      [quality || 'HD', callId]
    );

    res.json({ success: true, message: 'Call recording started' });
  } catch (error) {
    console.error('Start call recording error:', error);
    res.status(500).json({ success: false, message: 'Failed to start call recording' });
  }
};

exports.stopCallRecording = async (req, res) => {
  try {
    const { callId } = req.params;
    const { recordingUrl } = req.body;

    await pool.execute(
      'UPDATE calls SET recorded = true, recordingUrl = ? WHERE id = ?',
      [recordingUrl, callId]
    );

    res.json({ success: true, message: 'Call recording stopped' });
  } catch (error) {
    console.error('Stop call recording error:', error);
    res.status(500).json({ success: false, message: 'Failed to stop call recording' });
  }
};

exports.downloadCallRecording = async (req, res) => {
  try {
    const { callId } = req.params;
    const [calls] = await pool.execute('SELECT recordingUrl FROM calls WHERE id = ?', [callId]);
    const call = calls[0];

    if (!call || !call.recordingUrl) {
      return res.status(404).json({ success: false, message: 'Recording not found' });
    }

    res.json({ success: true, recordingUrl: call.recordingUrl });
  } catch (error) {
    console.error('Download call recording error:', error);
    res.status(500).json({ success: false, message: 'Failed to download call recording' });
  }
};

// LiveKit integration for WebRTC calls (chat-based call flow)
exports.startCall = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { callType } = req.body; // 'audio' or 'video'

    // Get the other user from the chat
    const [chats] = await pool.execute(
      'SELECT * FROM chats WHERE id = ? AND (senderId = ? OR receiverId = ?)',
      [chatId, req.user.id, req.user.id]
    );
    const chat = chats[0];

    if (!chat) {
      return res.status(404).json({ success: false, message: 'Chat not found' });
    }

    const otherUserId = chat.senderId === req.user.id ? chat.receiverId : chat.senderId;

    // Generate unique room name for this call
    const roomName = livekitService.generateCallRoomName(req.user.id, otherUserId);

    // Create LiveKit room
    const room = await livekitService.createRoom(roomName, {
      enableRecording: callType === 'video',
    });

    // Create call record in database
    const callId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO calls (id, callerId, receiverId, callType, callMode, status, livekitRoomId) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [callId, req.user.id, otherUserId, callType, 'one-to-one', 'initiated', room.roomId]
    );

    // Generate access token for caller
    const callerToken = livekitService.createAccessToken(
      req.user.id,
      req.user.username || req.user.email,
      roomName
    );

    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];
    const [callers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.callerId]);
    const [receivers] = await pool.execute('SELECT * FROM users WHERE id = ?', [call.receiverId]);
    call.caller = callers[0];
    call.receiver = receivers[0];

    res.json({
      success: true,
      call: formatCall(call),
      livekitRoom: room,
      accessToken: callerToken,
    });
  } catch (error) {
    console.error('Start call error:', error);
    res.status(500).json({ success: false, message: 'Failed to start call' });
  }
};

exports.answerCallByChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { callId, livekitRoomId } = req.body;

    // Update call status
    await pool.execute(
      'UPDATE calls SET status = ?, startedAt = NOW() WHERE id = ?',
      ['connected', callId]
    );

    // Get room name from LiveKit room ID
    const room = await livekitService.getRoom(livekitRoomId);

    if (!room) {
      return res.status(404).json({ success: false, message: 'LiveKit room not found' });
    }

    // Generate access token for receiver
    const receiverToken = livekitService.createAccessToken(
      req.user.id,
      req.user.username || req.user.email,
      room.roomName
    );

    res.json({
      success: true,
      message: 'Call answered successfully',
      accessToken: receiverToken,
      roomName: room.roomName,
    });
  } catch (error) {
    console.error('Answer call error:', error);
    res.status(500).json({ success: false, message: 'Failed to answer call' });
  }
};

exports.endCallByChat = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { callId, livekitRoomId } = req.body;

    const endedAt = new Date();

    // Update call status in database
    const [calls] = await pool.execute('SELECT * FROM calls WHERE id = ?', [callId]);
    const call = calls[0];

    if (call) {
      let duration = 0;
      if (call.startedAt) {
        duration = Math.floor((endedAt - new Date(call.startedAt)) / 1000);
      }

      await pool.execute(
        'UPDATE calls SET status = ?, endedAt = ?, duration = ? WHERE id = ?',
        ['ended', endedAt, duration, callId]
      );
    }

    // Delete LiveKit room
    if (livekitRoomId) {
      await livekitService.deleteRoom(livekitRoomId);
    }

    res.json({ success: true, message: 'Call ended successfully' });
  } catch (error) {
    console.error('End call error:', error);
    res.status(500).json({ success: false, message: 'Failed to end call' });
  }
};

exports.getCallToken = async (req, res) => {
  try {
    const { chatId } = req.params;
    const { livekitRoomId } = req.body;

    const room = await livekitService.getRoom(livekitRoomId);

    if (!room) {
      return res.status(404).json({ success: false, message: 'LiveKit room not found' });
    }

    // Generate access token
    const token = livekitService.createAccessToken(
      req.user.id,
      req.user.username || req.user.email,
      room.roomName
    );

    res.json({
      success: true,
      accessToken: token,
      roomName: room.roomName,
    });
  } catch (error) {
    console.error('Get call token error:', error);
    res.status(500).json({ success: false, message: 'Failed to get call token' });
  }
};
