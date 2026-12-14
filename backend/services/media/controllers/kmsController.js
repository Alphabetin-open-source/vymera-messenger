const kmsService = require('../services/kmsService');
const { logManualAudit } = require('../../../shared/middleware/auditLogger');

/**
 * AWS KMS Controller
 * Handles encryption key management using AWS KMS
 */

/**
 * Encrypt data using KMS
 */
const encryptData = async (req, res) => {
  try {
    const { data, keyId } = req.body;
    const userId = req.user?.id;
    
    const encrypted = await kmsService.encryptData(data, keyId);
    
    // Log the action
    if (userId) {
      await logManualAudit({
        userId,
        action: 'encrypt_data',
        resourceType: 'kms',
        details: JSON.stringify({ keyId }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'medium',
        category: 'security',
        tags: ['kms', 'encryption']
      });
    }
    
    res.json({
      success: true,
      encrypted
    });
  } catch (error) {
    console.error('Error encrypting data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to encrypt data'
    });
  }
};

/**
 * Decrypt data using KMS
 */
const decryptData = async (req, res) => {
  try {
    const { encryptedData, encryptedKey, iv, authTag } = req.body;
    const userId = req.user?.id;
    
    const decrypted = await kmsService.decryptData(encryptedData, encryptedKey, iv, authTag);
    
    // Log the action
    if (userId) {
      await logManualAudit({
        userId,
        action: 'decrypt_data',
        resourceType: 'kms',
        details: JSON.stringify({}),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'medium',
        category: 'security',
        tags: ['kms', 'decryption']
      });
    }
    
    res.json({
      success: true,
      decrypted
    });
  } catch (error) {
    console.error('Error decrypting data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to decrypt data'
    });
  }
};

/**
 * Generate a new data key
 */
const generateDataKey = async (req, res) => {
  try {
    const { keyId } = req.query;
    const userId = req.user?.id;
    
    const dataKey = await kmsService.generateDataKey(keyId);
    
    // Log the action
    if (userId) {
      await logManualAudit({
        userId,
        action: 'generate_data_key',
        resourceType: 'kms',
        details: JSON.stringify({ keyId }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'high',
        category: 'security',
        tags: ['kms', 'key_generation']
      });
    }
    
    res.json({
      success: true,
      dataKey: {
        encryptedKey: dataKey.encryptedKey.toString('base64')
      }
    });
  } catch (error) {
    console.error('Error generating data key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate data key'
    });
  }
};

/**
 * Create a new KMS key (admin only)
 */
const createKey = async (req, res) => {
  try {
    const { description } = req.body;
    const userId = req.user?.id;
    
    const key = await kmsService.createKey(description);
    
    // Log the action
    if (userId) {
      await logManualAudit({
        userId,
        action: 'create_kms_key',
        resourceType: 'kms',
        resourceId: key.keyId,
        details: JSON.stringify({ description }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'high',
        category: 'security',
        tags: ['kms', 'key_creation', 'admin']
      });
    }
    
    res.json({
      success: true,
      key
    });
  } catch (error) {
    console.error('Error creating KMS key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create KMS key'
    });
  }
};

/**
 * Get key metadata
 */
const getKeyMetadata = async (req, res) => {
  try {
    const { keyId } = req.params;
    
    const metadata = await kmsService.getKeyMetadata(keyId);
    
    res.json({
      success: true,
      metadata
    });
  } catch (error) {
    console.error('Error getting key metadata:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get key metadata'
    });
  }
};

/**
 * List all KMS keys (admin only)
 */
const listKeys = async (req, res) => {
  try {
    const { limit } = req.query;
    
    const keys = await kmsService.listKeys(parseInt(limit) || 100);
    
    res.json({
      success: true,
      keys
    });
  } catch (error) {
    console.error('Error listing keys:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to list keys'
    });
  }
};

/**
 * Disable a key (admin only)
 */
const disableKey = async (req, res) => {
  try {
    const { keyId } = req.params;
    const userId = req.user?.id;
    
    await kmsService.disableKey(keyId);
    
    // Log the action
    if (userId) {
      await logManualAudit({
        userId,
        action: 'disable_kms_key',
        resourceType: 'kms',
        resourceId: keyId,
        details: JSON.stringify({}),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'high',
        category: 'security',
        tags: ['kms', 'key_disable', 'admin']
      });
    }
    
    res.json({
      success: true,
      message: 'Key disabled successfully'
    });
  } catch (error) {
    console.error('Error disabling key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to disable key'
    });
  }
};

/**
 * Enable a key (admin only)
 */
const enableKey = async (req, res) => {
  try {
    const { keyId } = req.params;
    const userId = req.user?.id;
    
    await kmsService.enableKey(keyId);
    
    // Log the action
    if (userId) {
      await logManualAudit({
        userId,
        action: 'enable_kms_key',
        resourceType: 'kms',
        resourceId: keyId,
        details: JSON.stringify({}),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'high',
        category: 'security',
        tags: ['kms', 'key_enable', 'admin']
      });
    }
    
    res.json({
      success: true,
      message: 'Key enabled successfully'
    });
  } catch (error) {
    console.error('Error enabling key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to enable key'
    });
  }
};

/**
 * Generate random number using KMS
 */
const generateRandom = async (req, res) => {
  try {
    const { numberOfBytes } = req.query;
    
    const randomBytes = await kmsService.generateRandom(parseInt(numberOfBytes) || 32);
    
    res.json({
      success: true,
      random: randomBytes.toString('base64')
    });
  } catch (error) {
    console.error('Error generating random:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate random'
    });
  }
};

module.exports = {
  encryptData,
  decryptData,
  generateDataKey,
  createKey,
  getKeyMetadata,
  listKeys,
  disableKey,
  enableKey,
  generateRandom
};
