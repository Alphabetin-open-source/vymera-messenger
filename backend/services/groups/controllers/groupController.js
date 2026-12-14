const crypto = require('crypto');
const pool = require('../../../shared/db/connection');
const { getOnlineSocketId, sendExpoPush } = require('../../../socket/socketHandlers');
const { claimGroupMessages, previewText, isEnvelope } = require('../../../shared/lib/messageRelay');
const {
  parseJson,
  stringifyJson,
  formatGroup,
  formatGroupMember,
  formatMessage,
  isGroupAdmin,
  isGroupMember,
} = require('../../../shared/lib/helpers');

const PUBLIC_BASE = (process.env.PUBLIC_WEB_BASE || 'https://api.vymera.app').replace(/\/$/, '');

let inviteColReady = false;
const ensureInviteColumn = async () => {
  if (inviteColReady) return;
  try { await pool.execute('ALTER TABLE groups ADD COLUMN inviteCode TEXT'); } catch (e) {}
  inviteColReady = true;
};

const ensureInviteCode = async (group) => {
  await ensureInviteColumn();
  if (group?.inviteCode) return group.inviteCode;
  const code = crypto.randomBytes(5).toString('hex');
  await pool.execute('UPDATE groups SET inviteCode = ? WHERE id = ?', [code, group.id]);
  group.inviteCode = code;
  return code;
};

const getGroupForUser = async (groupId, userId) => {
  const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
  const group = groups[0];
  if (!group || !isGroupMember(group, userId)) return null;
  return group;
};

const getMemberUsers = async (memberIds) => {
  if (!memberIds.length) return [];
  const users = await Promise.all(
    memberIds.map(async (id) => {
      const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [id]);
      return users[0];
    })
  );
  return users.filter(u => u);
};

exports.getGroups = async (req, res) => {
  try {
    const [allGroups] = await pool.execute('SELECT * FROM groups ORDER BY updatedAt DESC');
    const userGroups = allGroups.filter((g) => isGroupMember(g, req.user.id));

    const formatted = await Promise.all(
      userGroups.map(async (group) => {
        const memberIds = parseJson(group.members, []);
        const memberUsers = await getMemberUsers(memberIds);
        return formatGroup(group, memberUsers);
      })
    );

    res.json({ success: true, groups: formatted });
  } catch (error) {
    console.error('Get groups error:', error);
    res.status(500).json({ success: false, message: 'Failed to get groups' });
  }
};

exports.createGroup = async (req, res) => {
  try {
    await ensureInviteColumn();
    const { name, groupPicture, description, memberIds = [] } = req.body;

    const uniqueMembers = [...new Set([req.user.id, ...memberIds])];
    const admins = [req.user.id];
    const groupId = require('uuid').v4();
    const inviteCode = crypto.randomBytes(5).toString('hex');

    try {
      await pool.execute(
        'INSERT INTO groups (id, name, groupPicture, description, ownerId, admins, members, inviteCode) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [groupId, name, groupPicture, description, req.user.id, stringifyJson(admins), stringifyJson(uniqueMembers), inviteCode]
      );
    } catch (e) {
      await pool.execute(
        'INSERT INTO groups (id, name, groupPicture, description, ownerId, admins, members) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [groupId, name, groupPicture, description, req.user.id, stringifyJson(admins), stringifyJson(uniqueMembers)]
      );
      try { await pool.execute('UPDATE groups SET inviteCode = ? WHERE id = ?', [inviteCode, groupId]); } catch (err) {}
    }

    const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
    const group = groups[0];
    const [owners] = await pool.execute('SELECT * FROM users WHERE id = ?', [group.ownerId]);
    group.owner = owners[0];

    const memberUsers = await getMemberUsers(uniqueMembers);
    const formatted = formatGroup(group, memberUsers);
    formatted.inviteUrl = `${PUBLIC_BASE}/g/${inviteCode}`;
    formatted.inviteCode = inviteCode;
    res.json({ success: true, group: formatted });
  } catch (error) {
    console.error('Create group error:', error);
    res.status(500).json({ success: false, message: 'Failed to create group' });
  }
};

exports.getGroup = async (req, res) => {
  try {
    const { groupId } = req.params;
    const group = await getGroupForUser(groupId, req.user.id);

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const memberIds = parseJson(group.members, []);
    const memberUsers = await getMemberUsers(memberIds);
    const [messages] = await pool.execute(
      'SELECT * FROM group_messages WHERE groupId = ? AND isDeleted = false ORDER BY createdAt ASC',
      [groupId]
    );

    const messagesWithSenders = await Promise.all(
      messages.map(async (msg) => {
        const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [msg.senderId]);
        return { ...msg, sender: senders[0] };
      })
    );

    res.json({
      success: true,
      group: {
        ...formatGroup(group, memberUsers),
        messages: messagesWithSenders.map((m) => formatMessage(m)),
      },
    });
  } catch (error) {
    console.error('Get group error:', error);
    res.status(500).json({ success: false, message: 'Failed to get group' });
  }
};

exports.updateGroup = async (req, res) => {
  try {
    const { groupId } = req.params;
    const { name, groupPicture, description } = req.body;

    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (!isGroupAdmin(group, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized to update group' });
    }

    const updateFields = [];
    const updateValues = [];
    
    if (name !== undefined) {
      updateFields.push('name = ?');
      updateValues.push(name);
    }
    if (groupPicture !== undefined) {
      updateFields.push('groupPicture = ?');
      updateValues.push(groupPicture);
    }
    if (description !== undefined) {
      updateFields.push('description = ?');
      updateValues.push(description);
    }
    
    if (updateFields.length > 0) {
      updateValues.push(groupId);
      await pool.execute(
        `UPDATE groups SET ${updateFields.join(', ')} WHERE id = ?`,
        updateValues
      );
    }

    const [updatedGroups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
    const updatedGroup = updatedGroups[0];

    res.json({ success: true, message: 'Group updated successfully', group: formatGroup(updatedGroup) });
  } catch (error) {
    console.error('Update group error:', error);
    res.status(500).json({ success: false, message: 'Failed to update group' });
  }
};

exports.deleteGroup = async (req, res) => {
  try {
    const { groupId } = req.params;
    const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
    const group = groups[0];

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    // Owner or any group admin may delete the group.
    const admins = parseJson(group.admins, []);
    const isOwner = group.ownerId === req.user.id;
    const isAdmin = Array.isArray(admins) && admins.includes(req.user.id);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Only owner or admin can delete group' });
    }

    await pool.execute('DELETE FROM groups WHERE id = ?', [groupId]);
    res.json({ success: true, message: 'Group deleted successfully' });
  } catch (error) {
    console.error('Delete group error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete group' });
  }
};

exports.addMember = async (req, res) => {
  try {
    const { groupId } = req.params;
    const { userId } = req.body;

    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (!isGroupAdmin(group, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized to add members' });
    }

    const members = parseJson(group.members, []);
    if (!members.includes(userId)) {
      members.push(userId);
      await pool.execute('UPDATE groups SET members = ? WHERE id = ?', [stringifyJson(members), groupId]);
    }

    res.json({ success: true, message: 'Member added successfully' });
  } catch (error) {
    console.error('Add member error:', error);
    res.status(500).json({ success: false, message: 'Failed to add member' });
  }
};

exports.removeMember = async (req, res) => {
  try {
    const { groupId, userId } = req.params;

    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const isSelf = userId === req.user.id;
    if (!isGroupAdmin(group, req.user.id) && !isSelf) {
      return res.status(403).json({ success: false, message: 'Not authorized to remove member' });
    }

    const members = parseJson(group.members, []).filter((id) => id !== userId);
    const admins = parseJson(group.admins, []).filter((id) => id !== userId);

    await pool.execute('UPDATE groups SET members = ?, admins = ? WHERE id = ?', [stringifyJson(members), stringifyJson(admins), groupId]);

    res.json({ success: true, message: 'Member removed successfully' });
  } catch (error) {
    console.error('Remove member error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove member' });
  }
};

exports.makeAdmin = async (req, res) => {
  try {
    const { groupId, userId } = req.params;
    const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
    const group = groups[0];

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    // WhatsApp-style: any admin (or the owner) can promote members.
    const requesterIsAdmin = group.ownerId === req.user.id || isGroupAdmin(group, req.user.id);
    if (!requesterIsAdmin) {
      return res.status(403).json({ success: false, message: 'Only group admins can make admins' });
    }

    const admins = parseJson(group.admins, []);
    if (!admins.includes(userId)) {
      admins.push(userId);
      await pool.execute('UPDATE groups SET admins = ? WHERE id = ?', [stringifyJson(admins), groupId]);
    }

    res.json({ success: true, message: 'Admin added successfully' });
  } catch (error) {
    console.error('Make admin error:', error);
    res.status(500).json({ success: false, message: 'Failed to make admin' });
  }
};

exports.removeAdmin = async (req, res) => {
  try {
    const { groupId, userId } = req.params;
    const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
    const group = groups[0];

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    // WhatsApp-style: any admin can dismiss another admin — but nobody
    // can strip the owner's powers.
    const requesterIsAdmin = group.ownerId === req.user.id || isGroupAdmin(group, req.user.id);
    if (!requesterIsAdmin) {
      return res.status(403).json({ success: false, message: 'Only group admins can remove admins' });
    }
    if (userId === group.ownerId) {
      return res.status(403).json({ success: false, message: 'The group owner cannot be removed as admin' });
    }

    const admins = parseJson(group.admins, []).filter((id) => id !== userId);
    await pool.execute('UPDATE groups SET admins = ? WHERE id = ?', [stringifyJson(admins), groupId]);

    res.json({ success: true, message: 'Admin removed successfully' });
  } catch (error) {
    console.error('Remove admin error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove admin' });
  }
};

exports.getMembers = async (req, res) => {
  try {
    const { groupId } = req.params;
    const group = await getGroupForUser(groupId, req.user.id);

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const memberIds = parseJson(group.members, []);
    const memberUsers = await getMemberUsers(memberIds);

    // Flat member objects (fullName/username) so clients never show "Member".
    const list = memberUsers.map((u) => formatGroupMember(u)).filter(Boolean);
    res.json({
      success: true,
      members: list,
      // Legacy nested shape kept for older clients.
      membersNested: list.map((u) => ({ user: u })),
      admins: parseJson(group.admins, []),
      ownerId: group.ownerId,
    });
  } catch (error) {
    console.error('Get members error:', error);
    res.status(500).json({ success: false, message: 'Failed to get members' });
  }
};

exports.updatePermissions = async (req, res) => {
  try {
    const { groupId } = req.params;
    const { whoCanSendMessages, whoCanEditGroupInfo, whoCanAddMembers } = req.body;

    const [groups] = await pool.execute('SELECT * FROM groups WHERE id = ?', [groupId]);
    const group = groups[0];
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (group.ownerId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Only owner can update permissions' });
    }

    const permissions = parseJson(group.permissions, {});
    if (whoCanSendMessages) permissions.whoCanSendMessages = whoCanSendMessages;
    if (whoCanEditGroupInfo) permissions.whoCanEditGroupInfo = whoCanEditGroupInfo;
    if (whoCanAddMembers) permissions.whoCanAddMembers = whoCanAddMembers;

    await pool.execute('UPDATE groups SET permissions = ? WHERE id = ?', [stringifyJson(permissions), groupId]);

    res.json({ success: true, message: 'Permissions updated successfully' });
  } catch (error) {
    console.error('Update permissions error:', error);
    res.status(500).json({ success: false, message: 'Failed to update permissions' });
  }
};

exports.sendMessage = async (req, res) => {
  try {
    const { groupId } = req.params;
    const { content, messageType, mediaUrl, mediaMetadata, mentions } = req.body;

    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const permissions = parseJson(group.permissions, {});
    if (permissions.whoCanSendMessages === 'admins' && !isGroupAdmin(group, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only admins can send messages' });
    }

    const messageId = require('uuid').v4();
    // Keep mediaUrl/metadata even when content is an E2EE envelope — attachments
    // must open without waiting on decrypt (document/location/contact).
    const metaStr = mediaMetadata
      ? (typeof mediaMetadata === 'string' ? mediaMetadata : JSON.stringify(mediaMetadata))
      : null;
    await pool.execute(
      'INSERT INTO group_messages (id, groupId, senderId, content, messageType, mediaUrl, mediaMetadata, mentions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [messageId, groupId, req.user.id, content, messageType || 'text', mediaUrl || null, metaStr, mentions ? JSON.stringify(mentions) : '[]']
    );

    const [messages] = await pool.execute('SELECT * FROM group_messages WHERE id = ?', [messageId]);
    const message = messages[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [message.senderId]);
    message.sender = senders[0];

    await pool.execute('UPDATE groups SET updatedAt = NOW(), lastMessageAt = NOW() WHERE id = ?', [groupId]);

    const formattedMessage = formatMessage(message);
    const io = req.app.get('io');
    if (io) {
      io.to(`group:${groupId}`).emit('new-group-message', { groupId, message: formattedMessage });
      // Also poke each member's own socket. A locked phone may still be
      // connected without having re-joined the group room.
      const preview = previewText(formattedMessage);
      parseJson(group.members, []).forEach((uid) => {
        if (uid === req.user.id) return;
        const sid = getOnlineSocketId(uid);
        if (sid) {
          io.to(sid).emit('new-group-message', { groupId, message: formattedMessage });
        }
        // Always push so lock-screen / killed app still gets the alert.
        // Foreground client suppresses when that group is open.
        sendExpoPush(uid, {
          title: group.name || 'Group',
          body: preview,
          data: { type: 'group-message', groupId, messageId },
          channelId: 'vymera-sys-msg-v5',
        });
      });
    }

    res.json({ success: true, message: formattedMessage });
  } catch (error) {
    console.error('Send group message error:', error);
    res.status(500).json({ success: false, message: 'Failed to send message' });
  }
};

exports.getMessages = async (req, res) => {
  try {
    const { groupId } = req.params;
    const limit = Math.min(parseInt(req.query.limit, 10) || 80, 200);

    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    // Peel this member's pending E2EE boxes (does not wipe group history).
    const pending = await claimGroupMessages(groupId, req.user.id);
    const claimedById = new Map((pending || []).map((m) => [m.id, m]));

    // Durable history for the group — fetch newest page, then oldest → newest.
    const [rowsDesc] = await pool.execute(
      `SELECT * FROM group_messages
       WHERE groupId = ? AND IFNULL(isDeleted, 0) = 0
       ORDER BY createdAt DESC LIMIT ?`,
      [groupId, limit]
    );
    const rows = [...(rowsDesc || [])].reverse();

    const messagesWithSenders = await Promise.all(
      rows.map(async (row) => {
        const claimed = claimedById.get(row.id);
        const msg = claimed
          ? { ...row, ...claimed, mediaUrl: claimed.mediaUrl || row.mediaUrl, mediaMetadata: claimed.mediaMetadata || row.mediaMetadata }
          : row;
        // Skip empty husks that lost both body and media.
        if (!msg.content && !msg.mediaUrl && (msg.messageType || 'text') === 'text') {
          return null;
        }
        const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [msg.senderId]);
        return { ...msg, sender: senders[0] };
      })
    );

    res.json({
      success: true,
      messages: messagesWithSenders.filter(Boolean).map(formatMessage),
      hasMore: false,
    });
  } catch (error) {
    console.error('Get group messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to get messages' });
  }
};

exports.editMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { content } = req.body;

    const [messages] = await pool.execute('SELECT * FROM group_messages WHERE id = ?', [messageId]);
    const message = messages[0];
    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    if (message.senderId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to edit this message' });
    }

    await pool.execute('UPDATE group_messages SET content = ?, isEdited = true, editedAt = NOW() WHERE id = ?', [content, messageId]);

    const [updatedMessages] = await pool.execute('SELECT * FROM group_messages WHERE id = ?', [messageId]);
    const updatedMessage = updatedMessages[0];
    const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [updatedMessage.senderId]);
    updatedMessage.sender = senders[0];

    res.json({ success: true, message: formatMessage(updatedMessage) });
  } catch (error) {
    console.error('Edit group message error:', error);
    res.status(500).json({ success: false, message: 'Failed to edit message' });
  }
};

exports.deleteMessage = async (req, res) => {
  try {
    const { groupId, messageId } = req.params;

    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const [messages] = await pool.execute('SELECT * FROM group_messages WHERE id = ?', [messageId]);
    const message = messages[0];
    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    if (message.senderId !== req.user.id && !isGroupAdmin(group, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this message' });
    }

    await pool.execute('UPDATE group_messages SET isDeleted = true, content = ? WHERE id = ?', ['This message was deleted', messageId]);

    res.json({ success: true, message: 'Message deleted successfully' });
  } catch (error) {
    console.error('Delete group message error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete message' });
  }
};

exports.pinMessage = async (req, res) => {
  try {
    const { groupId } = req.params;
    const { messageId } = req.body;

    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (!isGroupAdmin(group, req.user.id)) {
      return res.status(403).json({ success: false, message: 'Only admins can pin messages' });
    }

    await pool.execute('UPDATE group_messages SET isPinned = true WHERE id = ?', [messageId]);

    res.json({ success: true, message: 'Message pinned successfully' });
  } catch (error) {
    console.error('Pin message error:', error);
    res.status(500).json({ success: false, message: 'Failed to pin message' });
  }
};

exports.unpinMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    await pool.execute('UPDATE group_messages SET isPinned = false WHERE id = ?', [messageId]);
    res.json({ success: true, message: 'Message unpinned successfully' });
  } catch (error) {
    console.error('Unpin message error:', error);
    res.status(500).json({ success: false, message: 'Failed to unpin message' });
  }
};

exports.getPinnedMessages = async (req, res) => {
  try {
    const { groupId } = req.params;
    const [messages] = await pool.execute(
      'SELECT * FROM group_messages WHERE groupId = ? AND isPinned = true AND isDeleted = false ORDER BY createdAt DESC',
      [groupId]
    );

    const messagesWithSenders = await Promise.all(
      messages.map(async (msg) => {
        const [senders] = await pool.execute('SELECT * FROM users WHERE id = ?', [msg.senderId]);
        return { ...msg, sender: senders[0] };
      })
    );

    res.json({ success: true, messages: messagesWithSenders.map(formatMessage) });
  } catch (error) {
    console.error('Get pinned messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to get pinned messages' });
  }
};

exports.leaveGroup = async (req, res) => {
  try {
    const { groupId } = req.params;
    const group = await getGroupForUser(groupId, req.user.id);

    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }
    if (group.ownerId === req.user.id) {
      return res.status(400).json({ success: false, message: 'Owner cannot leave group' });
    }

    const members = parseJson(group.members, []).filter((id) => id !== req.user.id);
    const admins = parseJson(group.admins, []).filter((id) => id !== req.user.id);

    await pool.execute('UPDATE groups SET members = ?, admins = ? WHERE id = ?', [stringifyJson(members), stringifyJson(admins), groupId]);

    res.json({ success: true, message: 'Left group successfully' });
  } catch (error) {
    console.error('Leave group error:', error);
    res.status(500).json({ success: false, message: 'Failed to leave group' });
  }
};

exports.muteGroup = async (req, res) => {
  res.json({ success: true, message: 'Group mute status updated' });
};

exports.archiveGroup = async (req, res) => {
  res.json({ success: true, message: 'Group archive status updated' });
};

exports.getInvite = async (req, res) => {
  try {
    const { groupId } = req.params;
    const group = await getGroupForUser(groupId, req.user.id);
    if (!group) return res.status(404).json({ success: false, message: 'Group not found' });
    const code = await ensureInviteCode(group);
    res.json({
      success: true,
      inviteCode: code,
      inviteUrl: `${PUBLIC_BASE}/g/${code}`,
      name: group.name,
    });
  } catch (error) {
    console.error('getInvite', error);
    res.status(500).json({ success: false, message: 'Failed to create invite link' });
  }
};

exports.joinByInvite = async (req, res) => {
  try {
    await ensureInviteColumn();
    const code = String(req.params.code || '').trim();
    const [rows] = await pool.execute('SELECT * FROM groups WHERE inviteCode = ?', [code]);
    const group = rows[0];
    if (!group) return res.status(404).json({ success: false, message: 'Invite link is invalid or expired' });
    const members = parseJson(group.members, []);
    if (!members.includes(req.user.id)) {
      members.push(req.user.id);
      await pool.execute('UPDATE groups SET members = ? WHERE id = ?', [stringifyJson(members), group.id]);
    }
    const memberUsers = await getMemberUsers(members);
    res.json({ success: true, group: formatGroup({ ...group, members: stringifyJson(members) }, memberUsers) });
  } catch (error) {
    console.error('joinByInvite', error);
    res.status(500).json({ success: false, message: 'Failed to join group' });
  }
};
