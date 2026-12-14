const { v4: uuidv4 } = require('uuid');
const db = require('../../../shared/db/connection');
const { logManualAudit } = require('../../../shared/middleware/auditLogger');

/**
 * GDPR Compliance Controller
 * Handles Right to Delete, Right to Export, and Consent Management
 */

/**
 * Request data export for a user (GDPR Right to Export)
 */
const requestDataExport = async (req, res) => {
  try {
    const userId = req.user.id;
    
    // Create export request record
    const exportId = uuidv4();
    const connection = await db.getConnection();
    
    try {
      await connection.execute(
        `INSERT INTO data_export_requests (id, userId, status, requestedBy, requestedAt)
         VALUES (?, ?, 'pending', ?, NOW())`,
        [exportId, userId, userId]
      );
      
      // Log the action
      await logManualAudit({
        userId,
        action: 'request_data_export',
        resourceType: 'compliance',
        resourceId: exportId,
        details: JSON.stringify({ exportId }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'medium',
        category: 'compliance',
        tags: ['gdpr', 'data_export']
      });
      
      res.json({
        success: true,
        message: 'Data export request submitted. You will receive an email with your data export link within 24 hours.',
        exportId
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Error requesting data export:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to request data export'
    });
  }
};

/**
 * Process data export (internal function)
 */
const processExport = async (userId) => {
  const connection = await db.getConnection();
  
  try {
    // Collect all user data
    const userData = await collectUserData(userId);
    
    // Generate export file (JSON)
    const exportData = {
      exportedAt: new Date().toISOString(),
      userData: userData
    };
    
    // Upload to S3 or return as JSON
    return exportData;
  } finally {
    connection.release();
  }
};

/**
 * Collect all user data for export
 */
const collectUserData = async (userId) => {
  const connection = await db.getConnection();
  
  try {
    const userData = {};
    
    // User profile
    const [users] = await connection.execute(
      'SELECT id, alphaId, countryCode, mobileNumber, fullName, username, bio, statusMessage, email, createdAt, updatedAt FROM users WHERE id = ?',
      [userId]
    );
    userData.profile = users[0];
    
    // Devices
    const [devices] = await connection.execute(
      'SELECT deviceId, deviceName, platform, deviceModel, osVersion, appVersion, lastActive, isActive FROM devices WHERE userId = ?',
      [userId]
    );
    userData.devices = devices;
    
    // Sessions
    const [sessions] = await connection.execute(
      'SELECT sessionId, deviceFingerprint, ipAddress, userAgent, location, isActive, lastActivity, expiresAt FROM user_sessions WHERE userId = ?',
      [userId]
    );
    userData.sessions = sessions;
    
    // Chats (metadata only, not message content for privacy)
    const [chats] = await connection.execute(
      'SELECT id, senderId, receiverId, isPinned, isArchived, isMuted, lastMessageAt, createdAt, updatedAt FROM chats WHERE senderId = ? OR receiverId = ?',
      [userId, userId]
    );
    userData.chats = chats;
    
    // Groups
    const [groups] = await connection.execute(
      'SELECT id, name, description, groupPicture, lastMessageAt, createdAt FROM \`groups\` WHERE ownerId = ? OR FIND_IN_SET(?, members) > 0',
      [userId, userId]
    );
    userData.groups = groups;
    
    // Security logs
    const [securityLogs] = await connection.execute(
      'SELECT action, details, ipAddress, userAgent, createdAt FROM security_logs WHERE userId = ? ORDER BY createdAt DESC LIMIT 100',
      [userId]
    );
    userData.securityLogs = securityLogs;
    
    // Consent records
    const [consents] = await connection.execute(
      'SELECT consentType, consentVersion, isConsented, consentedAt, ipAddress FROM consent_records WHERE userId = ?',
      [userId]
    );
    userData.consents = consents;
    
    // Audit logs
    const [auditLogs] = await connection.execute(
      'SELECT action, resourceType, details, ipAddress, timestamp FROM comprehensive_audit_logs WHERE userId = ? ORDER BY timestamp DESC LIMIT 50',
      [userId]
    );
    userData.auditLogs = auditLogs;
    
    return userData;
  } finally {
    connection.release();
  }
};

/**
 * Request account deletion (GDPR Right to Delete)
 */
const requestAccountDeletion = async (req, res) => {
  try {
    const userId = req.user.id;
    const { reason, password } = req.body;
    
    // Verify password before allowing deletion
    // (This should be implemented with proper password verification)
    
    // Create deletion request
    const deletionId = uuidv4();
    const connection = await db.getConnection();
    
    try {
      await connection.execute(
        `INSERT INTO data_deletion_requests (id, userId, reason, status, requestedBy, requestedAt, scheduledFor)
         VALUES (?, ?, ?, 'pending', ?, NOW(), DATE_ADD(NOW(), INTERVAL 30 DAY))`,
        [deletionId, userId, reason, userId]
      );
      
      // Log the action
      await logManualAudit({
        userId,
        action: 'request_account_deletion',
        resourceType: 'compliance',
        resourceId: deletionId,
        details: JSON.stringify({ deletionId, reason }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'high',
        category: 'compliance',
        tags: ['gdpr', 'account_deletion', 'destructive']
      });
      
      res.json({
        success: true,
        message: 'Account deletion request submitted. Your account will be permanently deleted after 30 days. You can cancel this request within 30 days.',
        deletionId,
        scheduledFor: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Error requesting account deletion:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to request account deletion'
    });
  }
};

/**
 * Cancel account deletion request
 */
const cancelAccountDeletion = async (req, res) => {
  try {
    const userId = req.user.id;
    const { deletionId } = req.params;
    
    const connection = await db.getConnection();
    
    try {
      await connection.execute(
        `UPDATE data_deletion_requests SET status = 'cancelled', cancelledAt = NOW() 
         WHERE id = ? AND userId = ? AND status = 'pending'`,
        [deletionId, userId]
      );
      
      // Log the action
      await logManualAudit({
        userId,
        action: 'cancel_account_deletion',
        resourceType: 'compliance',
        resourceId: deletionId,
        details: JSON.stringify({ deletionId }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'medium',
        category: 'compliance',
        tags: ['gdpr', 'account_deletion']
      });
      
      res.json({
        success: true,
        message: 'Account deletion request cancelled successfully.'
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Error cancelling account deletion:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to cancel account deletion'
    });
  }
};

/**
 * Process account deletion (internal function)
 */
const processAccountDeletion = async (userId) => {
  const connection = await db.getConnection();
  
  try {
    // Start transaction
    await connection.beginTransaction();
    
    try {
      // Delete user data in order of dependencies
      await connection.execute('DELETE FROM comprehensive_audit_logs WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM consent_records WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM user_sessions WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM user_tokens WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM user_permissions WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM user_role_assignments WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM user_keys WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM devices WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM message_receipts WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM message_reactions WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM message_mentions WHERE mentionedUserId = ? OR mentionedBy = ?', [userId, userId]);
      await connection.execute('DELETE FROM group_role_assignments WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM group_permissions WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM channel_subscribers WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM api_keys WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM api_webhooks WHERE userId = ?', [userId]);
      await connection.execute('DELETE FROM businesses WHERE ownerId = ?', [userId]);
      
      // Delete messages sent by user
      await connection.execute('DELETE FROM messages WHERE senderId = ?', [userId]);
      await connection.execute('DELETE FROM group_messages WHERE senderId = ?', [userId]);
      
      // Delete chats where user is participant
      await connection.execute('DELETE FROM chats WHERE senderId = ? OR receiverId = ?', [userId, userId]);
      
      // Delete groups owned by user
      await connection.execute('DELETE FROM \`groups\` WHERE ownerId = ?', [userId]);
      
      // Delete user profile
      await connection.execute('DELETE FROM users WHERE id = ?', [userId]);
      
      await connection.commit();
      
      return true;
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    connection.release();
  }
};

/**
 * Record user consent
 */
const recordConsent = async (req, res) => {
  try {
    const userId = req.user.id;
    const { consentType, consentVersion, isConsented } = req.body;
    
    const connection = await db.getConnection();
    
    try {
      await connection.execute(
        `INSERT INTO consent_records (id, userId, consentType, consentVersion, isConsented, consentedAt, ipAddress, userAgent)
         VALUES (?, ?, ?, ?, ?, NOW(), ?, ?)`,
        [uuidv4(), userId, consentType, consentVersion, isConsented, req.ip, req.get('user-agent')]
      );
      
      // Log the action
      await logManualAudit({
        userId,
        action: 'record_consent',
        resourceType: 'compliance',
        details: JSON.stringify({ consentType, consentVersion, isConsented }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'info',
        category: 'compliance',
        tags: ['gdpr', 'consent']
      });
      
      res.json({
        success: true,
        message: 'Consent recorded successfully.'
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Error recording consent:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to record consent'
    });
  }
};

/**
 * Get user consent history
 */
const getConsentHistory = async (req, res) => {
  try {
    const userId = req.user.id;
    
    const connection = await db.getConnection();
    
    try {
      const [consents] = await connection.execute(
        'SELECT consentType, consentVersion, isConsented, consentedAt, ipAddress FROM consent_records WHERE userId = ? ORDER BY consentedAt DESC',
        [userId]
      );
      
      res.json({
        success: true,
        consents
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Error fetching consent history:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch consent history'
    });
  }
};

/**
 * Get data retention policies
 */
const getRetentionPolicies = async (req, res) => {
  try {
    const connection = await db.getConnection();
    
    try {
      const [policies] = await connection.execute(
        'SELECT policyName, dataType, retentionPeriod, retentionUnit, actionAfterRetention, isGlobal, isActive, description FROM data_retention_policies WHERE isActive = TRUE'
      );
      
      res.json({
        success: true,
        policies
      });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Error fetching retention policies:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch retention policies'
    });
  }
};

module.exports = {
  requestDataExport,
  requestAccountDeletion,
  cancelAccountDeletion,
  recordConsent,
  getConsentHistory,
  getRetentionPolicies,
  processExport,
  processAccountDeletion
};
