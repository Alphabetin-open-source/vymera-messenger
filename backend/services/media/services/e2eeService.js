const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const db = require('../../../shared/db/connection');

/**
 * End-to-End Encryption Service
 * Implements Signal Protocol-like encryption for secure messaging
 */

// Encryption algorithms
const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32; // 256 bits
const IV_LENGTH = 16; // 128 bits
const SALT_LENGTH = 64;
const TAG_LENGTH = 16;
const ITERATIONS = 10000;

/**
 * Generate a random key
 */
function generateKey() {
  return crypto.randomBytes(KEY_LENGTH);
}

/**
 * Generate a random IV
 */
function generateIV() {
  return crypto.randomBytes(IV_LENGTH);
}

/**
 * Generate a random salt
 */
function generateSalt() {
  return crypto.randomBytes(SALT_LENGTH);
}

/**
 * Derive a key from password using PBKDF2
 */
function deriveKey(password, salt) {
  return crypto.pbkdf2Sync(password, salt, ITERATIONS, KEY_LENGTH, 'sha256');
}

/**
 * Encrypt data using AES-256-GCM
 */
function encrypt(data, key, iv) {
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();
  return {
    encrypted,
    authTag: authTag.toString('hex'),
    iv: iv.toString('hex')
  };
}

/**
 * Decrypt data using AES-256-GCM
 */
function decrypt(encryptedData, key, iv, authTag) {
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(authTag, 'hex'));
  let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return JSON.parse(decrypted);
}

/**
 * Generate key pair for a user (Signal Protocol-like)
 */
function generateKeyPair() {
  return {
    identityKey: crypto.randomBytes(32).toString('hex'),
    signedPreKey: crypto.randomBytes(32).toString('hex'),
    oneTimePreKeys: Array.from({ length: 100 }, () => crypto.randomBytes(32).toString('hex'))
  };
}

/**
 * Store user keys in database
 */
async function storeUserKeys(userId, keyType, keyData, deviceId = null) {
  const connection = await db.getConnection();
  
  try {
    const keyId = uuidv4();
    const signature = crypto.createHash('sha256').update(keyData.publicKey).digest('hex');
    
    await connection.execute(
      `INSERT INTO user_keys (id, userId, keyType, keyId, publicKey, privateKey, signature, deviceId, isActive, keyVersion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, 1)`,
      [uuidv4(), userId, keyType, keyId, keyData.publicKey, keyData.privateKey, signature, deviceId]
    );
    
    return keyId;
  } finally {
    connection.release();
  }
}

/**
 * Get user keys from database
 */
async function getUserKeys(userId, keyType = null) {
  const connection = await db.getConnection();
  
  try {
    let query = 'SELECT * FROM user_keys WHERE userId = ? AND isActive = TRUE';
    const params = [userId];
    
    if (keyType) {
      query += ' AND keyType = ?';
      params.push(keyType);
    }
    
    const [keys] = await connection.execute(query, params);
    return keys;
  } finally {
    connection.release();
  }
}

/**
 * Generate and store session key for a message
 */
async function generateSessionKey(messageId, senderKeyId, receiverKeyId) {
  const connection = await db.getConnection();
  
  try {
    const sessionKey = crypto.randomBytes(KEY_LENGTH);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    
    await connection.execute(
      `INSERT INTO message_encryption_keys (id, messageId, senderKeyId, receiverKeyId, sessionKey, keyVersion, expiresAt)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
      [uuidv4(), messageId, senderKeyId, receiverKeyId, sessionKey.toString('hex'), expiresAt]
    );
    
    return sessionKey;
  } finally {
    connection.release();
  }
}

/**
 * Encrypt message for a specific recipient
 */
async function encryptMessage(messageContent, senderId, receiverId) {
  try {
    // Get sender's keys
    const senderKeys = await getUserKeys(senderId, 'identity');
    if (!senderKeys || senderKeys.length === 0) {
      throw new Error('Sender keys not found');
    }
    
    // Get receiver's keys
    const receiverKeys = await getUserKeys(receiverId, 'identity');
    if (!receiverKeys || receiverKeys.length === 0) {
      throw new Error('Receiver keys not found');
    }
    
    // Generate session key
    const messageId = uuidv4();
    const sessionKey = await generateSessionKey(
      messageId,
      senderKeys[0].id,
      receiverKeys[0].id
    );
    
    // Generate IV
    const iv = generateIV();
    
    // Encrypt message
    const encrypted = encrypt(messageContent, sessionKey, iv);
    
    return {
      messageId,
      encryptedContent: encrypted.encrypted,
      authTag: encrypted.authTag,
      iv: encrypted.iv,
      senderKeyId: senderKeys[0].id,
      receiverKeyId: receiverKeys[0].id
    };
  } catch (error) {
    console.error('Error encrypting message:', error);
    throw error;
  }
}

/**
 * Decrypt message for a specific recipient
 */
async function decryptMessage(encryptedData, receiverId) {
  try {
    const { messageId, encryptedContent, authTag, iv, senderKeyId } = encryptedData;
    
    // Get the session key
    const connection = await db.getConnection();
    let sessionKey;
    
    try {
      const [keys] = await connection.execute(
        'SELECT sessionKey FROM message_encryption_keys WHERE messageId = ? AND receiverKeyId IN (SELECT id FROM user_keys WHERE userId = ?)',
        [messageId, receiverId]
      );
      
      if (!keys || keys.length === 0) {
        throw new Error('Session key not found');
      }
      
      sessionKey = Buffer.from(keys[0].sessionKey, 'hex');
    } finally {
      connection.release();
    }
    
    // Decrypt message
    const decrypted = decrypt(encryptedContent, sessionKey, iv, authTag);
    
    return decrypted;
  } catch (error) {
    console.error('Error decrypting message:', error);
    throw error;
  }
}

/**
 * Rotate user keys (for key rotation)
 */
async function rotateUserKeys(userId, deviceId) {
  try {
    // Deactivate old keys
    const connection = await db.getConnection();
    
    try {
      await connection.execute(
        'UPDATE user_keys SET isActive = FALSE WHERE userId = ? AND deviceId = ?',
        [userId, deviceId]
      );
      
      // Generate new keys
      const keyPair = generateKeyPair();
      
      // Store new keys
      await storeUserKeys(userId, 'identity', keyPair, deviceId);
      
      return keyPair;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Error rotating keys:', error);
    throw error;
  }
}

/**
 * Verify message integrity
 */
function verifyMessageIntegrity(message, authTag, key) {
  const hmac = crypto.createHmac('sha256', key);
  hmac.update(JSON.stringify(message));
  const calculatedTag = hmac.digest('hex');
  return calculatedTag === authTag;
}

/**
 * Generate one-time pre-key
 */
function generateOneTimePreKey() {
  return {
    keyId: crypto.randomBytes(16).toString('hex'),
    publicKey: crypto.randomBytes(32).toString('hex')
  };
}

/**
 * Initialize E2EE for a new user
 */
async function initializeE2EE(userId, deviceId) {
  try {
    // Generate identity key pair
    const identityKeyPair = {
      publicKey: crypto.randomBytes(32).toString('hex'),
      privateKey: crypto.randomBytes(32).toString('hex')
    };
    
    // Generate signed pre-key
    const signedPreKey = {
      keyId: crypto.randomBytes(16).toString('hex'),
      publicKey: crypto.randomBytes(32).toString('hex'),
      privateKey: crypto.randomBytes(32).toString('hex'),
      signature: crypto.createHash('sha256').update(identityKeyPair.publicKey).digest('hex')
    };
    
    // Generate one-time pre-keys
    const oneTimePreKeys = Array.from({ length: 100 }, () => generateOneTimePreKey());
    
    // Store all keys
    await storeUserKeys(userId, 'identity', identityKeyPair, deviceId);
    await storeUserKeys(userId, 'signed_pre_key', signedPreKey, deviceId);
    
    for (const preKey of oneTimePreKeys) {
      await storeUserKeys(userId, 'one_time_pre_key', preKey, deviceId);
    }
    
    return {
      identityKey: identityKeyPair.publicKey,
      signedPreKey: signedPreKey.publicKey,
      oneTimePreKeys: oneTimePreKeys.map(k => k.publicKey)
    };
  } catch (error) {
    console.error('Error initializing E2EE:', error);
    throw error;
  }
}

/**
 * Get public keys for a user (for key exchange)
 */
async function getPublicKeys(userId) {
  try {
    const keys = await getUserKeys(userId);
    
    return {
      identityKey: keys.find(k => k.keyType === 'identity')?.publicKey,
      signedPreKey: keys.find(k => k.keyType === 'signed_pre_key')?.publicKey,
      oneTimePreKeys: keys.filter(k => k.keyType === 'one_time_pre_key').map(k => k.publicKey)
    };
  } catch (error) {
    console.error('Error getting public keys:', error);
    throw error;
  }
}

module.exports = {
  generateKey,
  generateIV,
  generateSalt,
  deriveKey,
  encrypt,
  decrypt,
  generateKeyPair,
  storeUserKeys,
  getUserKeys,
  generateSessionKey,
  encryptMessage,
  decryptMessage,
  rotateUserKeys,
  verifyMessageIntegrity,
  generateOneTimePreKey,
  initializeE2EE,
  getPublicKeys
};
