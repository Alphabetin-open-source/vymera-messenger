const e2eeService = require('../services/e2eeService');
const { logManualAudit } = require('../../../shared/middleware/auditLogger');

/**
 * E2EE Controller
 * Handles end-to-end encryption key management and message encryption/decryption
 */

/**
 * Initialize E2EE for a user
 */
const initializeE2EE = async (req, res) => {
  try {
    const userId = req.user.id;
    const { deviceId } = req.body;
    
    const keys = await e2eeService.initializeE2EE(userId, deviceId);
    
    // Log the action
    await logManualAudit({
      userId,
      action: 'initialize_e2ee',
      resourceType: 'e2ee',
      details: JSON.stringify({ deviceId }),
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      severity: 'high',
      category: 'security',
      tags: ['e2ee', 'encryption', 'key_generation']
    });
    
    res.json({
      success: true,
      message: 'E2EE initialized successfully',
      keys
    });
  } catch (error) {
    console.error('Error initializing E2EE:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to initialize E2EE'
    });
  }
};

/**
 * Get public keys for key exchange
 */
const getPublicKeys = async (req, res) => {
  try {
    const { userId } = req.params;
    
    const keys = await e2eeService.getPublicKeys(userId);
    
    res.json({
      success: true,
      keys
    });
  } catch (error) {
    console.error('Error getting public keys:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get public keys'
    });
  }
};

/**
 * Rotate user keys
 */
const rotateKeys = async (req, res) => {
  try {
    const userId = req.user.id;
    const { deviceId } = req.body;
    
    const newKeys = await e2eeService.rotateUserKeys(userId, deviceId);
    
    // Log the action
    await logManualAudit({
      userId,
      action: 'rotate_keys',
      resourceType: 'e2ee',
      details: JSON.stringify({ deviceId }),
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      severity: 'high',
      category: 'security',
      tags: ['e2ee', 'encryption', 'key_rotation']
    });
    
    res.json({
      success: true,
      message: 'Keys rotated successfully',
      newKeys
    });
  } catch (error) {
    console.error('Error rotating keys:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to rotate keys'
    });
  }
};

/**
 * Get user's stored keys
 */
const getUserKeys = async (req, res) => {
  try {
    const userId = req.user.id;
    const { keyType } = req.query;
    
    const keys = await e2eeService.getUserKeys(userId, keyType);
    
    // Don't return private keys
    const publicKeys = keys.map(key => ({
      id: key.id,
      keyType: key.keyType,
      keyId: key.keyId,
      publicKey: key.publicKey,
      signature: key.signature,
      isActive: key.isActive,
      keyVersion: key.keyVersion,
      createdAt: key.createdAt
    }));
    
    res.json({
      success: true,
      keys: publicKeys
    });
  } catch (error) {
    console.error('Error getting user keys:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get user keys'
    });
  }
};

/**
 * Encrypt a message
 */
const encryptMessage = async (req, res) => {
  try {
    const userId = req.user.id;
    const { content, receiverId } = req.body;
    
    const encrypted = await e2eeService.encryptMessage(content, userId, receiverId);
    
    res.json({
      success: true,
      encrypted
    });
  } catch (error) {
    console.error('Error encrypting message:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to encrypt message'
    });
  }
};

/**
 * Decrypt a message
 */
const decryptMessage = async (req, res) => {
  try {
    const userId = req.user.id;
    const { encryptedData } = req.body;
    
    const decrypted = await e2eeService.decryptMessage(encryptedData, userId);
    
    res.json({
      success: true,
      decrypted
    });
  } catch (error) {
    console.error('Error decrypting message:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to decrypt message'
    });
  }
};

/**
 * Delete user keys
 */
const deleteKeys = async (req, res) => {
  try {
    const userId = req.user.id;
    const { keyId } = req.params;
    
    const connection = require('../../../shared/db/connection');
    const conn = await connection.getConnection();
    
    try {
      await conn.execute(
        'UPDATE user_keys SET isActive = FALSE WHERE id = ? AND userId = ?',
        [keyId, userId]
      );
      
      // Log the action
      await logManualAudit({
        userId,
        action: 'delete_keys',
        resourceType: 'e2ee',
        resourceId: keyId,
        details: JSON.stringify({ keyId }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'high',
        category: 'security',
        tags: ['e2ee', 'encryption', 'key_deletion']
      });
      
      res.json({
        success: true,
        message: 'Keys deleted successfully'
      });
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('Error deleting keys:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete keys'
    });
  }
};

module.exports = {
  initializeE2EE,
  getPublicKeys,
  rotateKeys,
  getUserKeys,
  encryptMessage,
  decryptMessage,
  deleteKeys
};
