const pool = require('../../../shared/db/connection');
const fs = require('fs');
const path = require('path');

exports.createBackup = async (req, res) => {
  try {
    const { name, type } = req.body;
    const backupId = require('uuid').v4();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `backup-${timestamp}.json`;
    const backupPath = path.join(__dirname, '../backups', filename);

    // Ensure backups directory exists
    const backupsDir = path.join(__dirname, '../backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }

    // Fetch data based on type
    let data = {};
    
    if (type === 'full' || type === 'users') {
      const [users] = await pool.execute('SELECT * FROM users');
      data.users = users;
    }
    
    if (type === 'full' || type === 'messages') {
      const [messages] = await pool.execute('SELECT * FROM messages');
      data.messages = messages;
    }
    
    if (type === 'full' || type === 'groups') {
      const [groups] = await pool.execute('SELECT * FROM groups');
      data.groups = groups;
    }
    
    if (type === 'full' || type === 'calls') {
      const [calls] = await pool.execute('SELECT * FROM calls');
      data.calls = calls;
    }

    // Write backup file
    fs.writeFileSync(backupPath, JSON.stringify(data, null, 2));

    // Save backup record to database
    await pool.execute(
      'INSERT INTO backups (id, name, filename, type, size, createdBy, createdAt) VALUES (?, ?, ?, ?, ?, ?, NOW())',
      [backupId, name, filename, type, Buffer.byteLength(JSON.stringify(data)), req.user.id]
    );

    res.json({ success: true, message: 'Backup created successfully', backupId, filename });
  } catch (error) {
    console.error('Create backup error:', error);
    res.status(500).json({ success: false, message: 'Failed to create backup' });
  }
};

exports.getAllBackups = async (req, res) => {
  try {
    const [backups] = await pool.execute('SELECT * FROM backups ORDER BY createdAt DESC');
    res.json({ success: true, backups });
  } catch (error) {
    console.error('Get backups error:', error);
    res.status(500).json({ success: false, message: 'Failed to get backups' });
  }
};

exports.downloadBackup = async (req, res) => {
  try {
    const { backupId } = req.params;
    const [backups] = await pool.execute('SELECT * FROM backups WHERE id = ?', [backupId]);
    const backup = backups[0];

    if (!backup) {
      return res.status(404).json({ success: false, message: 'Backup not found' });
    }

    const backupPath = path.join(__dirname, '../backups', backup.filename);
    if (!fs.existsSync(backupPath)) {
      return res.status(404).json({ success: false, message: 'Backup file not found' });
    }

    res.download(backupPath, backup.filename);
  } catch (error) {
    console.error('Download backup error:', error);
    res.status(500).json({ success: false, message: 'Failed to download backup' });
  }
};

exports.restoreBackup = async (req, res) => {
  try {
    const { backupId } = req.params;
    const [backups] = await pool.execute('SELECT * FROM backups WHERE id = ?', [backupId]);
    const backup = backups[0];

    if (!backup) {
      return res.status(404).json({ success: false, message: 'Backup not found' });
    }

    const backupPath = path.join(__dirname, '../backups', backup.filename);
    if (!fs.existsSync(backupPath)) {
      return res.status(404).json({ success: false, message: 'Backup file not found' });
    }

    const data = JSON.parse(fs.readFileSync(backupPath, 'utf8'));

    // Restore data based on type
    if (data.users) {
      for (const user of data.users) {
        await pool.execute(
          'INSERT INTO users (id, username, fullName, email, password, phone, countryCode, profilePicture, statusMessage, bio, isOnline, isBlocked, isSuspended, isAdmin, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE username = VALUES(username), fullName = VALUES(fullName), email = VALUES(email)',
          [user.id, user.username, user.fullName, user.email, user.password, user.phone, user.countryCode, user.profilePicture, user.statusMessage, user.bio, user.isOnline, user.isBlocked, user.isSuspended, user.isAdmin, user.createdAt]
        );
      }
    }

    if (data.messages) {
      for (const message of data.messages) {
        await pool.execute(
          'INSERT INTO messages (id, senderId, receiverId, content, type, status, replyTo, forwardedFrom, disappearAfter, disappearAt, encrypted, reactions, mediaMetadata, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content), status = VALUES(status)',
          [message.id, message.senderId, message.receiverId, message.content, message.type, message.status, message.replyTo, message.forwardedFrom, message.disappearAfter, message.disappearAt, message.encrypted, message.reactions, message.mediaMetadata, message.createdAt]
        );
      }
    }

    if (data.groups) {
      for (const group of data.groups) {
        await pool.execute(
          'INSERT INTO groups (id, name, description, ownerId, admins, members, permissions, isPrivate, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)',
          [group.id, group.name, group.description, group.ownerId, JSON.stringify(group.admins), JSON.stringify(group.members), JSON.stringify(group.permissions), group.isPrivate, group.createdAt]
        );
      }
    }

    if (data.calls) {
      for (const call of data.calls) {
        await pool.execute(
          'INSERT INTO calls (id, callerId, receiverId, type, status, duration, startTime, endTime, encrypted, recorded, quality, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status), duration = VALUES(duration)',
          [call.id, call.callerId, call.receiverId, call.type, call.status, call.duration, call.startTime, call.endTime, call.encrypted, call.recorded, call.quality, call.createdAt]
        );
      }
    }

    res.json({ success: true, message: 'Backup restored successfully' });
  } catch (error) {
    console.error('Restore backup error:', error);
    res.status(500).json({ success: false, message: 'Failed to restore backup' });
  }
};

exports.deleteBackup = async (req, res) => {
  try {
    const { backupId } = req.params;
    const [backups] = await pool.execute('SELECT * FROM backups WHERE id = ?', [backupId]);
    const backup = backups[0];

    if (!backup) {
      return res.status(404).json({ success: false, message: 'Backup not found' });
    }

    const backupPath = path.join(__dirname, '../backups', backup.filename);
    if (fs.existsSync(backupPath)) {
      fs.unlinkSync(backupPath);
    }

    await pool.execute('DELETE FROM backups WHERE id = ?', [backupId]);

    res.json({ success: true, message: 'Backup deleted successfully' });
  } catch (error) {
    console.error('Delete backup error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete backup' });
  }
};

exports.scheduleBackup = async (req, res) => {
  try {
    const { schedule, type, name } = req.body; // schedule: 'daily', 'weekly', 'monthly'

    const scheduleId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO backup_schedules (id, name, schedule, type, createdBy, createdAt) VALUES (?, ?, ?, ?, ?, NOW())',
      [scheduleId, name, schedule, type, req.user.id]
    );

    res.json({ success: true, message: 'Backup scheduled successfully', scheduleId });
  } catch (error) {
    console.error('Schedule backup error:', error);
    res.status(500).json({ success: false, message: 'Failed to schedule backup' });
  }
};
