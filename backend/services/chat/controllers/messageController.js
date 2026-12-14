const pool = require('../../../shared/db/connection');

exports.getAllMessages = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const { search, status, type } = req.query;

    let query = 'SELECT * FROM messages';
    let countQuery = 'SELECT COUNT(*) as total FROM messages';
    const params = [];

    if (search) {
      query += ' WHERE content LIKE ?';
      countQuery += ' WHERE content LIKE ?';
      const searchTerm = `%${search}%`;
      params.push(searchTerm);
    }

    if (status) {
      const operator = search ? ' AND' : ' WHERE';
      query += `${operator} status = ?`;
      if (!search) countQuery += ` WHERE status = ?`;
      params.push(status);
    }

    if (type) {
      const operator = (search || status) ? ' AND' : ' WHERE';
      query += `${operator} type = ?`;
      if (!search && !status) countQuery += ` WHERE type = ?`;
      params.push(type);
    }

    query += ' ORDER BY createdAt DESC LIMIT ? OFFSET ?';
    const offset = (page - 1) * limit;
    params.push(limit, offset);

    const [messages] = await pool.execute(query, params);
    
    const countParams = search ? [search] : [];
    if (status) countParams.push(status);
    if (type) countParams.push(type);
    const [totalResult] = await pool.execute(countQuery, countParams);
    const total = totalResult[0].total;

    res.json({
      success: true,
      messages,
      hasMore: page * limit < total,
      total,
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to get messages' });
  }
};

exports.getMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const message = messages[0];

    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    res.json({ success: true, message });
  } catch (error) {
    console.error('Get message error:', error);
    res.status(500).json({ success: false, message: 'Failed to get message' });
  }
};

exports.deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    await pool.execute('DELETE FROM messages WHERE id = ?', [messageId]);
    res.json({ success: true, message: 'Message deleted successfully' });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete message' });
  }
};

exports.replyToMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { content, senderId } = req.body;

    const [originalMessages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const originalMessage = originalMessages[0];

    if (!originalMessage) {
      return res.status(404).json({ success: false, message: 'Original message not found' });
    }

    const replyId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO messages (id, senderId, receiverId, content, type, replyTo, status, encrypted, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())',
      [replyId, senderId, originalMessage.senderId, content, 'text', messageId, 'sent', true]
    );

    res.json({ success: true, message: 'Reply sent successfully', replyId });
  } catch (error) {
    console.error('Reply to message error:', error);
    res.status(500).json({ success: false, message: 'Failed to reply to message' });
  }
};

exports.forwardMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { receiverIds, senderId } = req.body;

    const [originalMessages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const originalMessage = originalMessages[0];

    if (!originalMessage) {
      return res.status(404).json({ success: false, message: 'Original message not found' });
    }

    const forwardedIds = [];
    for (const receiverId of receiverIds) {
      const forwardId = require('uuid').v4();
      await pool.execute(
        'INSERT INTO messages (id, senderId, receiverId, content, type, forwardedFrom, status, encrypted, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())',
        [forwardId, senderId, receiverId, originalMessage.content, originalMessage.type, messageId, 'sent', true]
      );
      forwardedIds.push(forwardId);
    }

    res.json({ success: true, message: 'Message forwarded successfully', forwardedIds });
  } catch (error) {
    console.error('Forward message error:', error);
    res.status(500).json({ success: false, message: 'Failed to forward message' });
  }
};

exports.getMessageReactions = async (req, res) => {
  try {
    const { messageId } = req.params;
    const [reactions] = await pool.execute('SELECT * FROM message_reactions WHERE messageId = ?', [messageId]);
    res.json({ success: true, reactions });
  } catch (error) {
    console.error('Get message reactions error:', error);
    res.status(500).json({ success: false, message: 'Failed to get message reactions' });
  }
};

exports.addMessageReaction = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { userId, emoji } = req.body;

    const reactionId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO message_reactions (id, messageId, userId, emoji, createdAt) VALUES (?, ?, ?, ?, NOW())',
      [reactionId, messageId, userId, emoji]
    );

    res.json({ success: true, message: 'Reaction added successfully', reactionId });
  } catch (error) {
    console.error('Add message reaction error:', error);
    res.status(500).json({ success: false, message: 'Failed to add message reaction' });
  }
};

exports.searchMessages = async (req, res) => {
  try {
    const { query } = req.params;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;

    const searchTerm = `%${query}%`;
    const offset = (page - 1) * limit;

    const [messages] = await pool.execute(
      'SELECT * FROM messages WHERE content LIKE ? ORDER BY createdAt DESC LIMIT ? OFFSET ?',
      [searchTerm, limit, offset]
    );

    const [totalResult] = await pool.execute(
      'SELECT COUNT(*) as total FROM messages WHERE content LIKE ?',
      [searchTerm]
    );
    const total = totalResult[0].total;

    res.json({
      success: true,
      messages,
      hasMore: page * limit < total,
      total,
    });
  } catch (error) {
    console.error('Search messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to search messages' });
  }
};

exports.setDisappearingMessages = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { disappearAfter } = req.body; // in seconds

    const disappearAt = new Date(Date.now() + disappearAfter * 1000);
    await pool.execute(
      'UPDATE messages SET disappearAfter = ?, disappearAt = ? WHERE id = ?',
      [disappearAfter, disappearAt, messageId]
    );

    res.json({ success: true, message: 'Disappearing messages enabled successfully' });
  } catch (error) {
    console.error('Set disappearing messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to set disappearing messages' });
  }
};

exports.disableDisappearingMessages = async (req, res) => {
  try {
    const { messageId } = req.params;
    await pool.execute(
      'UPDATE messages SET disappearAfter = NULL, disappearAt = NULL WHERE id = ?',
      [messageId]
    );

    res.json({ success: true, message: 'Disappearing messages disabled successfully' });
  } catch (error) {
    console.error('Disable disappearing messages error:', error);
    res.status(500).json({ success: false, message: 'Failed to disable disappearing messages' });
  }
};

exports.uploadVoiceMessage = async (req, res) => {
  try {
    const { senderId, receiverId, duration } = req.body;
    const audioFile = req.file;

    if (!audioFile) {
      return res.status(400).json({ success: false, message: 'Audio file is required' });
    }

    const messageId = require('uuid').v4();
    const audioUrl = `/uploads/voice/${audioFile.filename}`;

    await pool.execute(
      'INSERT INTO messages (id, senderId, receiverId, content, type, status, encrypted, mediaMetadata, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())',
      [messageId, senderId, receiverId, audioUrl, 'voice', 'sent', true, JSON.stringify({ duration, size: audioFile.size, format: audioFile.mimetype })]
    );

    res.json({ success: true, message: 'Voice message uploaded successfully', messageId, audioUrl });
  } catch (error) {
    console.error('Upload voice message error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload voice message' });
  }
};

exports.getVoiceMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const [messages] = await pool.execute('SELECT * FROM messages WHERE id = ?', [messageId]);
    const message = messages[0];

    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    if (message.type !== 'voice') {
      return res.status(400).json({ success: false, message: 'Not a voice message' });
    }

    const mediaMetadata = JSON.parse(message.mediaMetadata || '{}');
    res.json({
      success: true,
      message: {
        id: message.id,
        audioUrl: message.content,
        duration: mediaMetadata.duration,
        size: mediaMetadata.size,
        format: mediaMetadata.format,
      },
    });
  } catch (error) {
    console.error('Get voice message error:', error);
    res.status(500).json({ success: false, message: 'Failed to get voice message' });
  }
};
