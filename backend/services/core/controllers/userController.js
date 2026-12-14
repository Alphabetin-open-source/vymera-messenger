const pool = require('../../../shared/db/connection');
const { parseJson, stringifyJson, formatUser } = require('../../../shared/lib/helpers');

exports.deleteAccount = async (req, res) => {
  try {
    const { purgePersonalData } = require('../../../shared/lib/accountSafety');
    await purgePersonalData(req.user.id);
    res.json({ success: true, message: 'Account deleted' });
  } catch (error) {
    console.error('Delete account error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete account' });
  }
};

exports.exportAccount = async (req, res) => {
  try {
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = formatUser(users[0]);
    if (user) {
      delete user.otpCode;
      delete user.otpExpiresAt;
      delete user.otpAttempts;
      delete user.securityPin;
      delete user.password;
    }
    res.json({ success: true, export: { exportedAt: new Date().toISOString(), profile: user } });
  } catch (error) {
    console.error('Export account error:', error);
    res.status(500).json({ success: false, message: 'Failed to export account data' });
  }
};

exports.getProfile = async (req, res) => {
  try {
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    if (user && !user.alphaId) {
      const alphaId = `AC-${Math.floor(100000000 + Math.random() * 900000000)}`;
      await pool.execute('UPDATE users SET alphaId = ? WHERE id = ?', [alphaId, user.id]);
      user.alphaId = alphaId;
    }
    res.json({ success: true, user: formatUser(user) });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to get profile' });
  }
};

exports.myQrPng = async (req, res) => {
  try {
    let alphaId = req.user.alphaId;
    if (!alphaId) {
      alphaId = `AC-${Math.floor(100000000 + Math.random() * 900000000)}`;
      await pool.execute('UPDATE users SET alphaId = ? WHERE id = ?', [alphaId, req.user.id]);
    }
    const QRCode = require('qrcode');
    const buf = await QRCode.toBuffer(`vymera://u/${alphaId}`, {
      type: 'png',
      width: 640,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (error) {
    console.error('Profile QR error:', error);
    res.status(500).json({ success: false, message: 'Failed to create QR code' });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const { fullName, username, bio, statusMessage, profilePicture, mobileNumber, countryCode } = req.body;
    
    const updateFields = [];
    const updateValues = [];
    
    if (fullName !== undefined) {
      updateFields.push('fullName = ?');
      updateValues.push(fullName);
    }
    if (username !== undefined) {
      // Check if username is already taken by another user
      if (username) {
        const [existingUsers] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
        if (existingUsers.length > 0 && existingUsers[0].id !== req.user.id) {
          return res.status(400).json({ success: false, message: 'Username already taken' });
        }
      }
      updateFields.push('username = ?');
      updateValues.push(username);
    }
    if (bio !== undefined) {
      updateFields.push('bio = ?');
      updateValues.push(bio);
    }
    if (statusMessage !== undefined) {
      updateFields.push('statusMessage = ?');
      updateValues.push(statusMessage);
    }
    if (profilePicture !== undefined) {
      updateFields.push('profilePicture = ?');
      updateValues.push(profilePicture);
    }
    if (mobileNumber !== undefined) {
      const digits = String(mobileNumber).replace(/\D/g, '');
      if (digits.length < 5 || digits.length > 15) {
        return res.status(400).json({ success: false, message: 'Enter a valid mobile number' });
      }
      const [numUsers] = await pool.execute('SELECT * FROM users WHERE mobileNumber = ?', [digits]);
      if (numUsers.length > 0 && numUsers[0].id !== req.user.id) {
        return res.status(400).json({ success: false, message: 'This number is already registered' });
      }
      updateFields.push('mobileNumber = ?');
      updateValues.push(digits);
    }
    if (countryCode !== undefined) {
      updateFields.push('countryCode = ?');
      updateValues.push(String(countryCode).replace(/[^+0-9]/g, '') || '+91');
    }
    if (req.body.e2eePublicKey !== undefined) {
      const key = String(req.body.e2eePublicKey || '');
      if (key.length < 20 || key.length > 128) {
        return res.status(400).json({ success: false, message: 'Invalid encryption key' });
      }
      updateFields.push('e2eePublicKey = ?');
      updateValues.push(key);
    }
    
    if (updateFields.length === 0) {
      const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
      return res.json({ success: true, message: 'Profile updated successfully', user: formatUser(users[0]) });
    }
    
    updateValues.push(req.user.id);
    await pool.execute(
      `UPDATE users SET ${updateFields.join(', ')} WHERE id = ?`,
      updateValues
    );

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];

    res.json({ success: true, message: 'Profile updated successfully', user: formatUser(user) });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
};

exports.updateProfilePicture = async (req, res) => {
  try {
    const { profilePicture } = req.body;
    await pool.execute('UPDATE users SET profilePicture = ? WHERE id = ?', [profilePicture, req.user.id]);

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];

    res.json({ success: true, message: 'Profile picture updated successfully', user: formatUser(user) });
  } catch (error) {
    console.error('Update profile picture error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile picture' });
  }
};

exports.checkUsername = async (req, res) => {
  try {
    const { username } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
    res.json({ success: true, available: users.length === 0 });
  } catch (error) {
    console.error('Check username error:', error);
    res.status(500).json({ success: false, message: 'Failed to check username' });
  }
};

exports.updateUsername = async (req, res) => {
  try {
    const { username } = req.body;

    const [existingUsers] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
    if (existingUsers.length > 0 && existingUsers[0].id !== req.user.id) {
      return res.status(400).json({ success: false, message: 'Username already taken' });
    }

    await pool.execute('UPDATE users SET username = ? WHERE id = ?', [username, req.user.id]);

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];

    res.json({ success: true, message: 'Username updated successfully', user: formatUser(user) });
  } catch (error) {
    console.error('Update username error:', error);
    res.status(500).json({ success: false, message: 'Failed to update username' });
  }
};

exports.searchUsers = async (req, res) => {
  try {
    const { query } = req.query;
    const digits = String(query || '').replace(/\D/g, '');

    // Privacy rule: users can ONLY be discovered by their exact user ID
    // (alphaId), username, or mobile number — never by display name, so
    // people can't be found by strangers guessing names.
    let users;
    if (digits.length >= 5) {
      // Phone-like input: match the number part regardless of +/country code
      [users] = await pool.execute(
        'SELECT * FROM users WHERE (username LIKE ? OR alphaId LIKE ? OR mobileNumber LIKE ? OR (mobileNumber IS NOT NULL AND mobileNumber != \'\' AND INSTR(?, mobileNumber) > 0)) AND id != ? AND isBlocked = false AND isSuspended = false',
        [`%${query}%`, `%${query}%`, `%${digits}%`, digits, req.user.id]
      );
    } else {
      [users] = await pool.execute(
        'SELECT * FROM users WHERE (username LIKE ? OR alphaId LIKE ?) AND id != ? AND isBlocked = false AND isSuspended = false',
        [`%${query}%`, `%${query}%`, req.user.id]
      );
    }

    res.json({ success: true, users: users.map(formatUser) });
  } catch (error) {
    console.error('Search users error:', error);
    res.status(500).json({ success: false, message: 'Failed to search users' });
  }
};

// Phone-book match: only numbers the caller already has. Returns who is on Vymera.
exports.matchContacts = async (req, res) => {
  try {
    const raw = Array.isArray(req.body?.numbers) ? req.body.numbers : [];
    const wanted = [...new Set(
      raw.map((n) => String(n).replace(/\D/g, '').slice(-10)).filter((d) => d.length === 10)
    )].slice(0, 1500);
    if (!wanted.length) {
      return res.json({ success: true, users: [] });
    }

    const found = [];
    const seen = new Set();
    for (let i = 0; i < wanted.length; i += 80) {
      const chunk = wanted.slice(i, i + 80);
      const placeholders = chunk.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT * FROM users
         WHERE id != ?
           AND IFNULL(isBlocked, 0) = 0
           AND IFNULL(isSuspended, 0) = 0
           AND (
             substr(replace(replace(replace(IFNULL(mobileNumber, ''), '+', ''), ' ', ''), '-', ''), -10) IN (${placeholders})
             OR substr(replace(replace(IFNULL(email, ''), '@vymera.app', ''), '+', ''), -10) IN (${placeholders})
           )`,
        [req.user.id, ...chunk, ...chunk]
      );
      for (const row of rows) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        const digits = String(row.mobileNumber || '').replace(/\D/g, '').slice(-10);
        found.push({ ...formatUser(row), matchedDigits: digits });
      }
    }

    res.json({ success: true, users: found });
  } catch (error) {
    console.error('Match contacts error:', error);
    res.status(500).json({ success: false, message: 'Failed to match contacts' });
  }
};

exports.searchByAlphaId = async (req, res) => {
  try {
    const { alphaId } = req.params;
    // Also match the raw user id — QR codes minted before alphaId existed
    // encode the id, and those must still resolve.
    const [users] = await pool.execute('SELECT * FROM users WHERE alphaId = ? OR id = ?', [alphaId, alphaId]);
    const user = users[0];

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({ success: true, user: formatUser(user) });
  } catch (error) {
    console.error('Search by Alpha ID error:', error);
    res.status(500).json({ success: false, message: 'Failed to search user' });
  }
};

exports.searchByUsername = async (req, res) => {
  try {
    const { username } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
    const user = users[0];

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({ success: true, user: formatUser(user) });
  } catch (error) {
    console.error('Search by username error:', error);
    res.status(500).json({ success: false, message: 'Failed to search user' });
  }
};

exports.updatePrivacySettings = async (req, res) => {
  try {
    const adds = [
      "ALTER TABLE users ADD COLUMN readReceipts INTEGER DEFAULT 1",
      "ALTER TABLE users ADD COLUMN profilePhotoPrivacy TEXT DEFAULT 'everyone'",
      "ALTER TABLE users ADD COLUMN lastSeenPrivacy TEXT DEFAULT 'everyone'",
      "ALTER TABLE users ADD COLUMN statusMessagePrivacy TEXT DEFAULT 'everyone'",
    ];
    for (const sql of adds) {
      try { await pool.execute(sql); } catch (e) { /* column already exists */ }
    }
    const { profilePhoto, lastSeen, statusMessage, readReceipts } = req.body;
    
    const updateFields = [];
    const updateValues = [];
    
    if (profilePhoto !== undefined) {
      updateFields.push('profilePhotoPrivacy = ?');
      updateValues.push(profilePhoto);
    }
    if (lastSeen !== undefined) {
      updateFields.push('lastSeenPrivacy = ?');
      updateValues.push(lastSeen);
    }
    if (statusMessage !== undefined) {
      updateFields.push('statusMessagePrivacy = ?');
      updateValues.push(statusMessage);
    }
    if (readReceipts !== undefined) {
      updateFields.push('readReceipts = ?');
      updateValues.push(readReceipts ? 1 : 0);
    }
    
    if (updateFields.length === 0) {
      const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
      return res.json({ success: true, message: 'Privacy settings updated successfully', user: formatUser(users[0]) });
    }
    
    updateValues.push(req.user.id);
    await pool.execute(
      `UPDATE users SET ${updateFields.join(', ')} WHERE id = ?`,
      updateValues
    );

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    try {
      const io = req.app.get('io');
      const { notifyContacts } = require('../../../socket/socketHandlers');
      if (io) {
        notifyContacts(io, req.user.id, 'privacy-updated', {
          userId: req.user.id,
          lastSeenPrivacy: user.lastSeenPrivacy || 'everyone',
          profilePhotoPrivacy: user.profilePhotoPrivacy || 'everyone',
          statusMessagePrivacy: user.statusMessagePrivacy || 'everyone',
          isOnline: Number(user.isOnline) === 1 && user.lastSeenPrivacy !== 'nobody',
          lastSeen: user.lastSeenPrivacy === 'nobody' ? null : user.lastSeen,
          profilePicture: user.profilePhotoPrivacy === 'nobody' ? null : user.profilePicture,
          bio: user.statusMessagePrivacy === 'nobody' ? '' : user.bio,
        });
      }
    } catch (e) {}

    res.json({ success: true, message: 'Privacy settings updated successfully', user: formatUser(user) });
  } catch (error) {
    console.error('Update privacy settings error:', error);
    res.status(500).json({ success: false, message: 'Failed to update privacy settings' });
  }
};

exports.blockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    const blockedUsers = parseJson(user.blockedUsers, []);

    if (blockedUsers.includes(userId)) {
      return res.status(400).json({ success: false, message: 'User already blocked' });
    }

    blockedUsers.push(userId);
    await pool.execute('UPDATE users SET blockedUsers = ? WHERE id = ?', [stringifyJson(blockedUsers), req.user.id]);

    res.json({ success: true, message: 'User blocked successfully' });
  } catch (error) {
    console.error('Block user error:', error);
    res.status(500).json({ success: false, message: 'Failed to block user' });
  }
};

exports.unblockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    const blockedUsers = parseJson(user.blockedUsers, []).filter((id) => id !== userId);

    await pool.execute('UPDATE users SET blockedUsers = ? WHERE id = ?', [stringifyJson(blockedUsers), req.user.id]);

    res.json({ success: true, message: 'User unblocked successfully' });
  } catch (error) {
    console.error('Unblock user error:', error);
    res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
};

exports.getBlockedUsers = async (req, res) => {
  try {
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    const blockedIds = parseJson(user.blockedUsers, []);
    const blockedUsers = blockedIds.length
      ? await Promise.all(blockedIds.map(async (id) => {
          const [blockedUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [id]);
          return blockedUsers[0];
        }))
      : [];

    res.json({ success: true, blockedUsers: blockedUsers.filter(u => u).map(formatUser) });
  } catch (error) {
    console.error('Get blocked users error:', error);
    res.status(500).json({ success: false, message: 'Failed to get blocked users' });
  }
};

exports.getDevices = async (req, res) => {
  try {
    const [devices] = await pool.execute('SELECT * FROM devices WHERE userId = ?', [req.user.id]);
    res.json({ success: true, devices });
  } catch (error) {
    console.error('Get devices error:', error);
    res.status(500).json({ success: false, message: 'Failed to get devices' });
  }
};

exports.registerDevice = async (req, res) => {
  try {
    const { deviceId, deviceName, platform, deviceModel, osVersion, appVersion, pushToken } = req.body;
    if (!deviceId) {
      return res.status(400).json({ success: false, message: 'deviceId is required' });
    }

    const [existingDevices] = await pool.execute('SELECT * FROM devices WHERE userId = ? AND deviceId = ?', [req.user.id, deviceId]);
    const existing = existingDevices[0];
    // Never wipe a stored push token with null/undefined — AppNavigator
    // often re-registers the device without a token and was clearing FCM/Expo.
    const nextToken = (typeof pushToken === 'string' && pushToken.trim())
      ? pushToken.trim()
      : (existing?.pushToken || null);

    let device;
    if (existing) {
      await pool.execute(
        'UPDATE devices SET deviceName = ?, platform = ?, deviceModel = ?, osVersion = ?, appVersion = ?, pushToken = ?, lastActive = NOW(), isActive = true WHERE id = ?',
        [deviceName, platform, deviceModel, osVersion, appVersion, nextToken, existing.id]
      );
      const [updatedDevices] = await pool.execute('SELECT * FROM devices WHERE id = ?', [existing.id]);
      device = updatedDevices[0];
    } else {
      const rowId = require('uuid').v4();
      await pool.execute(
        'INSERT INTO devices (id, deviceId, deviceName, platform, deviceModel, osVersion, appVersion, pushToken, lastActive, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)',
        [rowId, deviceId, deviceName, platform, deviceModel, osVersion, appVersion, nextToken, req.user.id]
      );
      const [newDevices] = await pool.execute('SELECT * FROM devices WHERE id = ?', [rowId]);
      device = newDevices[0];
    }

    // Also keep a copy on the user row so push can fall back if devices rows lag.
    if (nextToken) {
      try {
        await pool.execute('ALTER TABLE users ADD COLUMN pushToken TEXT');
      } catch (e) {}
      try {
        await pool.execute('UPDATE users SET pushToken = ? WHERE id = ?', [nextToken, req.user.id]);
      } catch (e) {}
    }

    res.json({
      success: true,
      message: 'Device registered successfully',
      device,
      hasPushToken: !!(device?.pushToken),
    });
  } catch (error) {
    console.error('Register device error:', error);
    res.status(500).json({ success: false, message: 'Failed to register device' });
  }
};

exports.updateNotifPrefs = async (req, res) => {
  try {
    try {
      await pool.execute('ALTER TABLE users ADD COLUMN notifPrefs TEXT');
    } catch (e) {}
    const bool = (v, fallback) => {
      if (v === undefined || v === null) return fallback;
      return v === true || v === 'true' || v === 1 || v === '1';
    };
    // Privacy-first: hide message text on lock screen by default.
    const prefs = {
      msg_preview: bool(req.body?.msg_preview, false),
      msg_hide_sender: bool(req.body?.msg_hide_sender, false),
      msg_popup: bool(req.body?.msg_popup, true),
    };
    await pool.execute('UPDATE users SET notifPrefs = ? WHERE id = ?', [JSON.stringify(prefs), req.user.id]);
    res.json({ success: true, prefs });
  } catch (error) {
    console.error('Update notif prefs error:', error);
    res.status(500).json({ success: false, message: 'Failed to save notification privacy' });
  }
};

exports.removeDevice = async (req, res) => {
  try {
    const { deviceId } = req.params;
    await pool.execute('DELETE FROM devices WHERE userId = ? AND deviceId = ?', [req.user.id, deviceId]);

    // Sync linked-device logout: force that session out + refresh phone list.
    try {
      const { emitToDevice, emitToUser } = require('../../../socket/socketHandlers');
      emitToDevice(req.user.id, deviceId, 'force-logout', {
        reason: 'device-removed',
        deviceId,
      });
      emitToUser(req.user.id, 'devices-changed', { deviceId, removed: true }, { allowStale: true });
    } catch (e) {}

    res.json({ success: true, message: 'Device removed successfully' });
  } catch (error) {
    console.error('Remove device error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove device' });
  }
};

const ensureBackupTable = () =>
  pool.execute(`CREATE TABLE IF NOT EXISTS user_backups (
    id VARCHAR(64) PRIMARY KEY,
    userId VARCHAR(64) UNIQUE,
    data MEDIUMTEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

// Save the user's chat backup (WhatsApp-style; lets a user restore on a new device)
exports.saveChatBackup = async (req, res) => {
  try {
    try { await pool.execute('DELETE FROM user_backups WHERE userId = ?', [req.user.id]); } catch (e) {}
    return res.status(400).json({
      success: false,
      message: 'Chat backup stays in your Google Drive. This server does not store chats.',
    });
  } catch (error) {
    console.error('Save backup error:', error);
    res.status(500).json({ success: false, message: 'Failed to save backup' });
  }
};

exports.getChatBackup = async (req, res) => {
  try {
    try { await pool.execute('DELETE FROM user_backups WHERE userId = ?', [req.user.id]); } catch (e) {}
    res.json({ success: true, backup: null });
  } catch (error) {
    console.error('Get backup error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch backup' });
  }
};

exports.pullAlerts = async (req, res) => {
  try {
    const { takeAlerts } = require('../../../shared/lib/alertQueue');
    const waitMs = req.query.wait === '0' ? 0 : 20000;
    const deadline = Date.now() + waitMs;
    let alerts = await takeAlerts(req.user.id);
    while (!alerts.length && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      alerts = await takeAlerts(req.user.id);
    }
    res.json({ success: true, alerts });
  } catch (error) {
    console.error('Pull alerts error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch alerts' });
  }
};

/** Encrypted vault blob — survives device change (ciphertext only). */
const ensureVaultTable = async () => {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS user_vault (
        userId VARCHAR(64) PRIMARY KEY,
        packageJson LONGTEXT NOT NULL,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
  } catch (e) {}
};

exports.saveVault = async (req, res) => {
  try {
    await ensureVaultTable();
    const pkg = req.body?.package;
    if (!pkg || typeof pkg !== 'object') {
      return res.status(400).json({ success: false, message: 'Vault package required' });
    }
    // Cap ~4MB JSON to protect DB.
    const raw = JSON.stringify(pkg);
    if (raw.length > 4 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'Vault package too large' });
    }
    await pool.execute(
      `INSERT INTO user_vault (userId, packageJson, updatedAt) VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE packageJson = VALUES(packageJson), updatedAt = NOW()`,
      [req.user.id, raw]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Save vault error:', error);
    res.status(500).json({ success: false, message: 'Failed to save vault' });
  }
};

exports.getVault = async (req, res) => {
  try {
    await ensureVaultTable();
    const [rows] = await pool.execute(
      'SELECT packageJson, updatedAt FROM user_vault WHERE userId = ?',
      [req.user.id]
    );
    if (!rows[0]) return res.json({ success: true, package: null });
    let pkg = null;
    try { pkg = JSON.parse(rows[0].packageJson); } catch (e) {}
    res.json({ success: true, package: pkg, updatedAt: rows[0].updatedAt });
  } catch (error) {
    console.error('Get vault error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch vault' });
  }
};

exports.updateStatus = async (req, res) => {
  try {
    const online = !!req.body.isOnline;
    await pool.execute('UPDATE users SET isOnline = ?, lastSeen = NOW() WHERE id = ?', [online ? 1 : 0, req.user.id]);
    if (!online && req.body.gone) {
      const { dropOnline } = require('../../../socket/socketHandlers');
      dropOnline(req.user.id);
    }
    const io = req.app.get('io');
    if (io) {
      const { announcePresence } = require('../../../socket/socketHandlers');
      announcePresence(io, req.user.id, online);
    }

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];

    res.json({ success: true, message: 'Status updated successfully', user: formatUser(user) });
  } catch (error) {
    console.error('Update status error:', error);
    res.status(500).json({ success: false, message: 'Failed to update status' });
  }
};
