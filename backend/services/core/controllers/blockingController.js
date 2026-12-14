const pool = require('../../../shared/db/connection');

exports.blockUser = async (req, res) => {
  try {
    const { blockerId, blockedId } = req.body;

    const blockId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO blocked_users (id, blockerId, blockedId, createdAt) VALUES (?, ?, ?, NOW())',
      [blockId, blockerId, blockedId]
    );

    res.json({ success: true, message: 'User blocked successfully', blockId });
  } catch (error) {
    console.error('Block user error:', error);
    res.status(500).json({ success: false, message: 'Failed to block user' });
  }
};

exports.unblockUser = async (req, res) => {
  try {
    const { blockerId, blockedId } = req.body;

    await pool.execute(
      'DELETE FROM blocked_users WHERE blockerId = ? AND blockedId = ?',
      [blockerId, blockedId]
    );

    res.json({ success: true, message: 'User unblocked successfully' });
  } catch (error) {
    console.error('Unblock user error:', error);
    res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
};

exports.getBlockedUsers = async (req, res) => {
  try {
    const { userId } = req.user;

    const [blockedUsers] = await pool.execute(
      'SELECT bu.*, u.fullName, u.username, u.profilePicture FROM blocked_users bu JOIN users u ON bu.blockedId = u.id WHERE bu.blockerId = ?',
      [userId]
    );

    res.json({ success: true, blockedUsers });
  } catch (error) {
    console.error('Get blocked users error:', error);
    res.status(500).json({ success: false, message: 'Failed to get blocked users' });
  }
};

exports.reportUser = async (req, res) => {
  try {
    const { ensureComplianceSchema } = require('../../../shared/lib/accountSafety');
    await ensureComplianceSchema();
    const { reportedId, reason, description, messageId, reportType } = req.body;
    const reporterId = req.user.id;
    if (!reportedId || !reason) {
      return res.status(400).json({ success: false, message: 'A person and a reason are required' });
    }
    if (reportedId === reporterId) {
      return res.status(400).json({ success: false, message: 'You cannot report yourself' });
    }
    const allowed = ['spam', 'harassment', 'abuse', 'impersonation', 'illegal', 'other'];
    const safeReason = allowed.includes(reason) ? reason : 'other';

    const reportId = require('uuid').v4();
    await pool.execute(
      'INSERT INTO user_reports (id, reporterId, reportedId, reason, description, status, messageId, reportType, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())',
      [reportId, reporterId, reportedId, safeReason, description || '', 'pending', messageId || null, reportType || 'user']
    );

    res.json({ success: true, message: 'User reported successfully', reportId });
  } catch (error) {
    console.error('Report user error:', error);
    res.status(500).json({ success: false, message: 'Failed to report user' });
  }
};

exports.getReports = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const { status } = req.query;

    let query = 'SELECT ur.*, reporter.fullName as reporterName, reporter.username as reporterUsername, reported.fullName as reportedName, reported.username as reportedUsername FROM user_reports ur JOIN users reporter ON ur.reporterId = reporter.id JOIN users reported ON ur.reportedId = reported.id';
    let countQuery = 'SELECT COUNT(*) as total FROM user_reports';
    const params = [];

    if (status) {
      query += ' WHERE ur.status = ?';
      countQuery += ' WHERE status = ?';
      params.push(status);
    }

    query += ' ORDER BY ur.createdAt DESC LIMIT ? OFFSET ?';
    const offset = (page - 1) * limit;
    params.push(limit, offset);

    const [reports] = await pool.execute(query, params);
    
    const countParams = status ? [status] : [];
    const [totalResult] = await pool.execute(countQuery, countParams);
    const total = totalResult[0].total;

    res.json({
      success: true,
      reports,
      hasMore: page * limit < total,
      total,
    });
  } catch (error) {
    console.error('Get reports error:', error);
    res.status(500).json({ success: false, message: 'Failed to get reports' });
  }
};

exports.getReportDetails = async (req, res) => {
  try {
    const { reportId } = req.params;
    const [reports] = await pool.execute('SELECT * FROM user_reports WHERE id = ?', [reportId]);
    const report = reports[0];

    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    res.json({ success: true, report });
  } catch (error) {
    console.error('Get report details error:', error);
    res.status(500).json({ success: false, message: 'Failed to get report details' });
  }
};

exports.takeReportAction = async (req, res) => {
  try {
    const { reportId } = req.params;
    const { action, notes } = req.body;
    const [existing] = await pool.execute('SELECT * FROM user_reports WHERE id = ?', [reportId]);
    const report = existing[0];
    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    await pool.execute(
      'UPDATE user_reports SET status = ?, action = ?, notes = ?, reviewedAt = NOW() WHERE id = ?',
      [action === 'dismiss' ? 'dismissed' : 'actioned', action, notes || '', reportId]
    );
    if (action === 'suspend') {
      await pool.execute('UPDATE users SET isSuspended = 1 WHERE id = ?', [report.reportedId]);
    }
    if (action === 'block') {
      await pool.execute('UPDATE users SET isBlocked = 1 WHERE id = ?', [report.reportedId]);
    }

    res.json({ success: true, message: 'Report action taken successfully' });
  } catch (error) {
    console.error('Take report action error:', error);
    res.status(500).json({ success: false, message: 'Failed to take report action' });
  }
};
