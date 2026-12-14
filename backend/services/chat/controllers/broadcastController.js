const pool = require('../../../shared/db/connection');

exports.createBroadcastList = async (req, res) => {
  try {
    const { name, description, recipientIds, createdBy } = req.body;

    const listId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO broadcast_lists (id, name, description, recipientIds, createdBy, createdAt) VALUES (?, ?, ?, ?, ?, NOW())',
      [listId, name, description, JSON.stringify(recipientIds), createdBy]
    );

    res.json({ success: true, message: 'Broadcast list created successfully', listId });
  } catch (error) {
    console.error('Create broadcast list error:', error);
    res.status(500).json({ success: false, message: 'Failed to create broadcast list' });
  }
};

exports.getAllBroadcastLists = async (req, res) => {
  try {
    const [lists] = await pool.execute('SELECT * FROM broadcast_lists ORDER BY createdAt DESC');
    const formattedLists = lists.map(list => ({
      ...list,
      recipientIds: JSON.parse(list.recipientIds || '[]')
    }));
    res.json({ success: true, lists: formattedLists });
  } catch (error) {
    console.error('Get broadcast lists error:', error);
    res.status(500).json({ success: false, message: 'Failed to get broadcast lists' });
  }
};

exports.getBroadcastList = async (req, res) => {
  try {
    const { listId } = req.params;
    const [lists] = await pool.execute('SELECT * FROM broadcast_lists WHERE id = ?', [listId]);
    const list = lists[0];

    if (!list) {
      return res.status(404).json({ success: false, message: 'Broadcast list not found' });
    }

    res.json({ success: true, list: { ...list, recipientIds: JSON.parse(list.recipientIds || '[]') } });
  } catch (error) {
    console.error('Get broadcast list error:', error);
    res.status(500).json({ success: false, message: 'Failed to get broadcast list' });
  }
};

exports.updateBroadcastList = async (req, res) => {
  try {
    const { listId } = req.params;
    const { name, description, recipientIds } = req.body;

    await pool.execute(
      'UPDATE broadcast_lists SET name = ?, description = ?, recipientIds = ?, updatedAt = NOW() WHERE id = ?',
      [name, description, JSON.stringify(recipientIds), listId]
    );

    res.json({ success: true, message: 'Broadcast list updated successfully' });
  } catch (error) {
    console.error('Update broadcast list error:', error);
    res.status(500).json({ success: false, message: 'Failed to update broadcast list' });
  }
};

exports.deleteBroadcastList = async (req, res) => {
  try {
    const { listId } = req.params;
    await pool.execute('DELETE FROM broadcast_lists WHERE id = ?', [listId]);
    res.json({ success: true, message: 'Broadcast list deleted successfully' });
  } catch (error) {
    console.error('Delete broadcast list error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete broadcast list' });
  }
};

exports.sendBroadcastMessage = async (req, res) => {
  try {
    const { listId } = req.params;
    const { content, senderId, type } = req.body;

    const [lists] = await pool.execute('SELECT * FROM broadcast_lists WHERE id = ?', [listId]);
    const list = lists[0];

    if (!list) {
      return res.status(404).json({ success: false, message: 'Broadcast list not found' });
    }

    const recipientIds = JSON.parse(list.recipientIds || '[]');
    const messageIds = [];

    for (const recipientId of recipientIds) {
      const messageId = require('uuid').v4();
      await pool.execute(
        'INSERT INTO messages (id, senderId, receiverId, content, type, status, encrypted, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, NOW())',
        [messageId, senderId, recipientId, content, type || 'text', 'sent', true]
      );
      messageIds.push(messageId);
    }

    res.json({ success: true, message: 'Broadcast message sent successfully', messageIds });
  } catch (error) {
    console.error('Send broadcast message error:', error);
    res.status(500).json({ success: false, message: 'Failed to send broadcast message' });
  }
};

exports.addRecipient = async (req, res) => {
  try {
    const { listId } = req.params;
    const { userId } = req.body;

    const [lists] = await pool.execute('SELECT * FROM broadcast_lists WHERE id = ?', [listId]);
    const list = lists[0];

    if (!list) {
      return res.status(404).json({ success: false, message: 'Broadcast list not found' });
    }

    const recipientIds = JSON.parse(list.recipientIds || '[]');
    if (!recipientIds.includes(userId)) {
      recipientIds.push(userId);
      await pool.execute(
        'UPDATE broadcast_lists SET recipientIds = ?, updatedAt = NOW() WHERE id = ?',
        [JSON.stringify(recipientIds), listId]
      );
    }

    res.json({ success: true, message: 'Recipient added successfully' });
  } catch (error) {
    console.error('Add recipient error:', error);
    res.status(500).json({ success: false, message: 'Failed to add recipient' });
  }
};

exports.removeRecipient = async (req, res) => {
  try {
    const { listId, userId } = req.params;

    const [lists] = await pool.execute('SELECT * FROM broadcast_lists WHERE id = ?', [listId]);
    const list = lists[0];

    if (!list) {
      return res.status(404).json({ success: false, message: 'Broadcast list not found' });
    }

    const recipientIds = JSON.parse(list.recipientIds || '[]');
    const updatedIds = recipientIds.filter(id => id !== userId);

    await pool.execute(
      'UPDATE broadcast_lists SET recipientIds = ?, updatedAt = NOW() WHERE id = ?',
      [JSON.stringify(updatedIds), listId]
    );

    res.json({ success: true, message: 'Recipient removed successfully' });
  } catch (error) {
    console.error('Remove recipient error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove recipient' });
  }
};
