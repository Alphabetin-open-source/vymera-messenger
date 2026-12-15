const pool = require('../../../shared/db/connection');
const { formatUser } = require('../../../shared/lib/helpers');
const blockingController = require('./blockingController');

// Vymera is end-to-end encrypted: staff must never see users' phone numbers.
// Admin APIs return a masked number (country code + last 2 digits only).
const formatAdminUser = (user) => {
  const u = formatUser(user);
  if (!u) return null;
  const digits = String(u.mobileNumber || '').replace(/\D/g, '');
  u.mobileNumber = digits ? `••••••${digits.slice(-2)}` : '';
  return u;
};

exports.getDashboard = async (req, res) => {
  const count = async (query, params = []) => {
    const [result] = await pool.execute(query, params);
    const rows = Array.isArray(result) ? result : result && result.rows ? result.rows : [];
    return rows.length ? (rows[0].count ?? 0) : 0;
  };
  try {
    const totalUsers = await count('SELECT COUNT(*) as count FROM users');
    const activeUsers = await count('SELECT COUNT(*) as count FROM users WHERE isOnline = 1');
    const totalMessages = await count('SELECT COUNT(*) as count FROM messages');
    const encryptedMessages = await count('SELECT COUNT(*) as count FROM messages WHERE encrypted = 1');
    const totalGroups = await count('SELECT COUNT(*) as count FROM groups');
    let totalChannels = 0;
    let totalChannelPosts = 0;
    try { totalChannels = await count('SELECT COUNT(*) as count FROM channels'); } catch (e) {}
    try { totalChannelPosts = await count('SELECT COUNT(*) as count FROM channel_posts'); } catch (e) {}
    const totalCalls = await count('SELECT COUNT(*) as count FROM calls');
    const voiceCalls = await count('SELECT COUNT(*) as count FROM calls WHERE callType = "voice"');
    const videoCalls = await count('SELECT COUNT(*) as count FROM calls WHERE callType = "video"');

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const messagesToday = await count('SELECT COUNT(*) as count FROM messages WHERE createdAt >= ?', [today.toISOString()]);
    const messagesDelivered = await count('SELECT COUNT(*) as count FROM messages WHERE status = "delivered"');
    const messagesRead = await count('SELECT COUNT(*) as count FROM messages WHERE status = "read"');
    const messagesFailed = await count('SELECT COUNT(*) as count FROM messages WHERE status = "failed"');

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [userRows] = await pool.execute('SELECT createdAt FROM users WHERE createdAt >= ?', [thirtyDaysAgo.toISOString()]);
    const users = Array.isArray(userRows) ? userRows : (userRows && userRows.rows) || [];

    const dailyRegistrations = users.reduce((acc, user) => {
      const date = String(user.createdAt).split('T')[0].split(' ')[0];
      acc[date] = (acc[date] || 0) + 1;
      return acc;
    }, {});

    const dailyRegistrationsArray = Object.entries(dailyRegistrations)
      .map(([date, count]) => ({ _id: date, count }))
      .sort((a, b) => a._id.localeCompare(b._id));

    const [recentRows] = await pool.execute('SELECT id, fullName, username, alphaId, createdAt, isOnline FROM users WHERE isAdmin = 0 ORDER BY createdAt DESC LIMIT 5');
    const recentUsers = Array.isArray(recentRows) ? recentRows : (recentRows && recentRows.rows) || [];

    res.json({
      success: true,
      dashboard: {
        totalUsers,
        activeUsers,
        totalMessages,
        totalGroups,
        totalChannels,
        totalChannelPosts,
        totalCalls,
        encryptedMessages,
        voiceCalls,
        videoCalls,
        messagesToday,
        messagesDelivered,
        messagesRead,
        messagesFailed,
        dailyRegistrations: dailyRegistrationsArray,
        recentUsers,
      },
    });
  } catch (error) {
    console.error('Get dashboard error:', error);
    res.status(500).json({ success: false, message: 'Failed to get dashboard data' });
  }
};

exports.getUsers = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const { search } = req.query;

    let query = 'SELECT * FROM users';
    let countQuery = 'SELECT COUNT(*) as total FROM users';
    const params = [];

    if (search) {
      query += ' WHERE fullName LIKE ? OR username LIKE ? OR alphaId LIKE ? OR mobileNumber LIKE ?';
      countQuery += ' WHERE fullName LIKE ? OR username LIKE ? OR alphaId LIKE ? OR mobileNumber LIKE ?';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }

    query += ' ORDER BY createdAt DESC LIMIT ? OFFSET ?';
    const offset = (page - 1) * limit;
    params.push(limit, offset);

    const [users] = await pool.execute(query, params);
    
    const countParams = search ? params.slice(0, 4) : [];
    const [totalResult] = await pool.execute(countQuery, countParams);
    const total = totalResult[0].total;

    res.json({
      success: true,
      users: users.map(formatAdminUser),
      hasMore: page * limit < total,
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ success: false, message: 'Failed to get users' });
  }
};

exports.getUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const user = users[0];

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({ success: true, user: formatAdminUser(user) });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ success: false, message: 'Failed to get user' });
  }
};

exports.verifyUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const user = users[0];

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    await pool.execute('UPDATE users SET isMobileVerified = true WHERE id = ?', [userId]);

    res.json({ success: true, message: 'User verified successfully' });
  } catch (error) {
    console.error('Verify user error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify user' });
  }
};

exports.suspendUser = async (req, res) => {
  try {
    const { userId } = req.params;

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const user = users[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    await pool.execute('UPDATE users SET isSuspended = true WHERE id = ?', [userId]);

    res.json({ success: true, message: 'User suspended successfully' });
  } catch (error) {
    console.error('Suspend user error:', error);
    res.status(500).json({ success: false, message: 'Failed to suspend user' });
  }
};

exports.unsuspendUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const user = users[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    await pool.execute('UPDATE users SET isSuspended = false WHERE id = ?', [userId]);
    res.json({ success: true, message: 'User unsuspended successfully' });
  } catch (error) {
    console.error('Unsuspend user error:', error);
    res.status(500).json({ success: false, message: 'Failed to unsuspend user' });
  }
};

exports.blockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const user = users[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (user.isAdmin) {
      return res.status(400).json({ success: false, message: 'Cannot block an admin user' });
    }
    await pool.execute('UPDATE users SET isBlocked = true WHERE id = ?', [userId]);
    res.json({ success: true, message: 'User blocked successfully' });
  } catch (error) {
    console.error('Block user error:', error);
    res.status(500).json({ success: false, message: 'Failed to block user' });
  }
};

exports.unblockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const user = users[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    await pool.execute('UPDATE users SET isBlocked = false WHERE id = ?', [userId]);
    res.json({ success: true, message: 'User unblocked successfully' });
  } catch (error) {
    console.error('Unblock user error:', error);
    res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
};

exports.deleteUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
    const user = users[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (user.isAdmin) {
      return res.status(400).json({ success: false, message: 'Cannot delete an admin user' });
    }
    await pool.execute('DELETE FROM users WHERE id = ?', [userId]);
    res.json({ success: true, message: 'User deleted successfully' });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete user' });
  }
};

exports.getReports = async (req, res) => blockingController.getReports(req, res);

exports.getReport = async (req, res) => blockingController.getReportDetails(req, res);

exports.takeReportAction = async (req, res) => blockingController.takeReportAction(req, res);

exports.getUserAnalytics = async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const [users] = await pool.execute('SELECT createdAt, lastSeen FROM users WHERE createdAt >= ?', [startDate]);

    const dailyRegistrations = users.reduce((acc, user) => {
      const date = user.createdAt.toISOString().split('T')[0];
      acc[date] = (acc[date] || 0) + 1;
      return acc;
    }, {});

    const dailyActiveUsers = users.reduce((acc, user) => {
      if (user.lastSeen) {
        const date = user.lastSeen.toISOString().split('T')[0];
        acc[date] = (acc[date] || 0) + 1;
      }
      return acc;
    }, {});

    res.json({
      success: true,
      analytics: {
        dailyRegistrations: Object.entries(dailyRegistrations).map(([date, count]) => ({ _id: date, count })),
        dailyActiveUsers: Object.entries(dailyActiveUsers).map(([date, count]) => ({ _id: date, count })),
      },
    });
  } catch (error) {
    console.error('Get user analytics error:', error);
    res.status(500).json({ success: false, message: 'Failed to get user analytics' });
  }
};

exports.getMessageAnalytics = async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const [messages] = await pool.execute('SELECT createdAt FROM messages WHERE createdAt >= ?', [startDate]);

    const dailyMessages = messages.reduce((acc, message) => {
      const date = message.createdAt.toISOString().split('T')[0];
      acc[date] = (acc[date] || 0) + 1;
      return acc;
    }, {});

    res.json({
      success: true,
      analytics: {
        dailyMessages: Object.entries(dailyMessages).map(([date, count]) => ({ _id: date, count })),
      },
    });
  } catch (error) {
    console.error('Get message analytics error:', error);
    res.status(500).json({ success: false, message: 'Failed to get message analytics' });
  }
};

exports.getCallAnalytics = async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const [calls] = await pool.execute('SELECT createdAt FROM calls WHERE createdAt >= ?', [startDate]);

    const dailyCalls = calls.reduce((acc, call) => {
      const date = call.createdAt.toISOString().split('T')[0];
      acc[date] = (acc[date] || 0) + 1;
      return acc;
    }, {});

    res.json({
      success: true,
      analytics: {
        dailyCalls: Object.entries(dailyCalls).map(([date, count]) => ({ _id: date, count })),
      },
    });
  } catch (error) {
    console.error('Get call analytics error:', error);
    res.status(500).json({ success: false, message: 'Failed to get call analytics' });
  }
};

exports.getSystemStatus = async (req, res) => {
  try {
    res.json({
      success: true,
      status: {
        server: 'running',
        database: 'connected',
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error('Get system status error:', error);
    res.status(500).json({ success: false, message: 'Failed to get system status' });
  }
};

exports.getSystemLogs = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 50;

    const offset = (page - 1) * limit;
    const [logs] = await pool.execute(
      'SELECT * FROM security_logs ORDER BY createdAt DESC LIMIT ? OFFSET ?',
      [limit, offset]
    );

    const [totalResult] = await pool.execute('SELECT COUNT(*) as total FROM security_logs');
    const total = totalResult[0].total;

    const logsWithUsers = await Promise.all(
      logs.map(async (log) => {
        const [users] = await pool.execute('SELECT fullName, username, alphaId FROM users WHERE id = ?', [log.userId]);
        return { ...log, user: users[0] ? { fullName: users[0].fullName, username: users[0].username, alphaId: users[0].alphaId } : null };
      })
    );

    res.json({ success: true, logs: logsWithUsers, hasMore: page * limit < total });
  } catch (error) {
    console.error('Get system logs error:', error);
    res.status(500).json({ success: false, message: 'Failed to get system logs' });
  }
};

// ---------- Admin account: email, username, password reset ----------

// Update the logged-in admin's email + username (Admin Panel > Profile).
exports.updateAdminProfile = async (req, res) => {
  try {
    const { email, username } = req.body;
    const fields = [];
    const values = [];

    if (email !== undefined) {
      const trimmed = String(email).trim().toLowerCase();
      if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        return res.status(400).json({ success: false, message: 'Enter a valid email address' });
      }
      const [dupes] = await pool.execute('SELECT id FROM users WHERE email = ? AND id != ?', [trimmed, req.user.id]);
      if (dupes.length) {
        return res.status(400).json({ success: false, message: 'Email already in use' });
      }
      fields.push('email = ?');
      values.push(trimmed || null);
    }

    if (username !== undefined) {
      const trimmed = String(username).trim().toLowerCase();
      if (!/^[a-z0-9_]{3,30}$/.test(trimmed)) {
        return res.status(400).json({ success: false, message: 'Username must be 3-30 chars (letters, numbers, _)' });
      }
      const [dupes] = await pool.execute('SELECT id FROM users WHERE username = ? AND id != ?', [trimmed, req.user.id]);
      if (dupes.length) {
        return res.status(400).json({ success: false, message: 'Username already taken' });
      }
      fields.push('username = ?');
      values.push(trimmed);
    }

    if (!fields.length) {
      return res.status(400).json({ success: false, message: 'Nothing to update' });
    }

    values.push(req.user.id);
    await pool.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    res.json({ success: true, message: 'Profile updated', user: formatUser(users[0]) });
  } catch (error) {
    console.error('Update admin profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
};

// Forgot-password: issue a short-lived reset token. In production this
// would be emailed to the admin; in dev the token is returned so the
// flow can be tested end-to-end without an SMTP server.
const RESET_TTL_MS = 15 * 60 * 1000;

exports.forgotAdminPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }
    const { ensureTables } = require('../services/supportService');
    const { sendMail } = require('../services/mailService');
    await ensureTables();

    const lookup = String(email).trim();
    const [admins] = await pool.execute(
      'SELECT * FROM users WHERE (isAdmin = 1 OR isAdmin = true) AND (lower(email) = lower(?) OR username = ?)',
      [lookup, lookup]
    );
    const admin = admins[0];
    const generic = { success: true, message: 'If that account exists, a reset email was sent. It expires in 15 minutes.' };

    if (!admin || !admin.email) return res.json(generic);

    const crypto = require('crypto');
    const token = crypto.randomBytes(32).toString('hex');
    await pool.execute('DELETE FROM admin_password_resets WHERE userId = ?', [admin.id]);
    await pool.execute(
      'INSERT INTO admin_password_resets (token, userId, expiresAt) VALUES (?, ?, ?)',
      [token, admin.id, Date.now() + RESET_TTL_MS]
    );

    await sendMail({
      to: admin.email,
      subject: 'Reset your Vymera admin password',
      text: `Hello ${admin.fullName || admin.username},

A password reset was requested for your Vymera admin account.

Open the admin sign-in page, choose Forgot password, then paste this token and set a new password:

${token}

This token expires in 15 minutes and can be used once. If you did not ask for this, ignore this email.

— Vymera
support@vymera.app`,
    });

    res.json(generic);
  } catch (error) {
    console.error('Forgot admin password error:', error);
    res.status(500).json({ success: false, message: 'Request failed' });
  }
};

exports.resetAdminPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ success: false, message: 'Token and new password are required' });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters' });
    }
    const { ensureTables } = require('../services/supportService');
    await ensureTables();

    const [rows] = await pool.execute('SELECT * FROM admin_password_resets WHERE token = ?', [String(token).trim()]);
    const entry = rows[0];
    if (!entry || Number(entry.expiresAt) < Date.now()) {
      if (entry) await pool.execute('DELETE FROM admin_password_resets WHERE token = ?', [entry.token]);
      return res.status(400).json({ success: false, message: 'Reset link is invalid or expired' });
    }
    await pool.execute('DELETE FROM admin_password_resets WHERE token = ?', [entry.token]);

    const bcrypt = require('bcryptjs');
    const hashed = await bcrypt.hash(String(newPassword), 10);
    await pool.execute('UPDATE users SET password = ? WHERE id = ?', [hashed, entry.userId]);

    res.json({ success: true, message: 'Password updated. You can now sign in.' });
  } catch (error) {
    console.error('Reset admin password error:', error);
    res.status(500).json({ success: false, message: 'Password reset failed' });
  }
};

exports.listSupportTickets = async (req, res) => {
  try {
    const { listTickets } = require('../services/supportService');
    const tickets = await listTickets({
      source: req.query.source || undefined,
      status: req.query.status || undefined,
    });
    res.json({ success: true, tickets });
  } catch (error) {
    console.error('Admin list tickets error:', error);
    res.status(500).json({ success: false, message: 'Could not load tickets' });
  }
};

exports.getSupportTicket = async (req, res) => {
  try {
    const { getTicket } = require('../services/supportService');
    const data = await getTicket(req.params.id);
    if (!data) return res.status(404).json({ success: false, message: 'Ticket not found' });
    res.json({ success: true, ...data });
  } catch (error) {
    console.error('Admin get ticket error:', error);
    res.status(500).json({ success: false, message: 'Could not load ticket' });
  }
};

exports.replySupportTicket = async (req, res) => {
  try {
    const { replyTicket } = require('../services/supportService');
    const { body, close } = req.body || {};
    const text = String(body || '').trim();
    if (!text && !close) {
      return res.status(400).json({ success: false, message: 'Reply text is required' });
    }
    const data = await replyTicket(req.params.id, {
      body: text || 'This request is closed.',
      close: !!close,
    });
    if (!data) return res.status(404).json({ success: false, message: 'Ticket not found' });
    res.json({ success: true, ...data });
  } catch (error) {
    console.error('Admin reply ticket error:', error);
    res.status(500).json({ success: false, message: 'Could not send the reply' });
  }
};

exports.listGroups = async (req, res) => {
  try {
    const q = String(req.query.search || '').trim().toLowerCase();
    const [rows] = await pool.execute(
      'SELECT id, name, description, ownerId, members, admins, inviteCode, createdAt, updatedAt FROM groups ORDER BY updatedAt DESC LIMIT 200'
    );
    const { parseJson } = require('../../../shared/lib/helpers');
    let groups = (rows || []).map((g) => {
      const members = parseJson(g.members, []);
      const admins = parseJson(g.admins, []);
      return {
        id: g.id,
        _id: g.id,
        name: g.name,
        description: g.description || '',
        ownerId: g.ownerId,
        memberCount: members.length,
        adminCount: admins.length,
        inviteCode: g.inviteCode || null,
        inviteUrl: g.inviteCode ? `https://api.vymera.app/g/${g.inviteCode}` : null,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
      };
    });
    if (q) {
      groups = groups.filter((g) =>
        String(g.name || '').toLowerCase().includes(q)
        || String(g.description || '').toLowerCase().includes(q)
        || String(g.id || '').toLowerCase().includes(q)
      );
    }
    res.json({ success: true, groups, total: groups.length });
  } catch (error) {
    console.error('Admin listGroups', error);
    res.status(500).json({ success: false, message: 'Failed to list groups' });
  }
};

exports.deleteGroup = async (req, res) => {
  try {
    const { groupId } = req.params;
    const [rows] = await pool.execute('SELECT id FROM groups WHERE id = ?', [groupId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Group not found' });
    try { await pool.execute('DELETE FROM group_messages WHERE groupId = ?', [groupId]); } catch (e) {}
    await pool.execute('DELETE FROM groups WHERE id = ?', [groupId]);
    res.json({ success: true, message: 'Group deleted' });
  } catch (error) {
    console.error('Admin deleteGroup', error);
    res.status(500).json({ success: false, message: 'Failed to delete group' });
  }
};
