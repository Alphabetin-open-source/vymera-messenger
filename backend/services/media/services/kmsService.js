const AWS = require('aws-sdk');

/**
 * AWS KMS Service
 * Manages encryption keys using AWS Key Management Service
 */

// Initialize KMS client
const kms = new AWS.KMS({
  region: process.env.AWS_REGION || 'us-east-1',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
});

/**
 * Generate a new data key
 */
async function generateDataKey(keyId = null) {
  try {
    const params = {
      KeyId: keyId || process.env.KMS_KEY_ID,
      KeySpec: 'AES_256'
    };
    
    const result = await kms.generateDataKey(params).promise();
    
    return {
      plaintextKey: result.Plaintext,
      encryptedKey: result.CiphertextBlob
    };
  } catch (error) {
    console.error('Error generating data key:', error);
    throw error;
  }
}

/**
 * Decrypt a data key
 */
async function decryptDataKey(encryptedKey) {
  try {
    const params = {
      CiphertextBlob: encryptedKey
    };
    
    const result = await kms.decrypt(params).promise();
    
    return result.Plaintext;
  } catch (error) {
    console.error('Error decrypting data key:', error);
    throw error;
  }
}

/**
 * Encrypt data using KMS
 */
async function encryptData(data, keyId = null) {
  try {
    const dataKey = await generateDataKey(keyId);
    
    // Use the plaintext key to encrypt data
    const crypto = require('crypto');
    const algorithm = 'aes-256-gcm';
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(algorithm, dataKey.plaintextKey, iv);
    
    let encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag();
    
    return {
      encryptedData: encrypted,
      encryptedKey: dataKey.encryptedKey,
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex')
    };
  } catch (error) {
    console.error('Error encrypting data:', error);
    throw error;
  }
}

/**
 * Decrypt data using KMS
 */
async function decryptData(encryptedData, encryptedKey, iv, authTag) {
  try {
    // Decrypt the data key
    const dataKey = await decryptDataKey(encryptedKey);
    
    // Use the decrypted key to decrypt data
    const crypto = require('crypto');
    const algorithm = 'aes-256-gcm';
    const decipher = crypto.createDecipheriv(algorithm, dataKey, Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(authTag, 'hex'));
    
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    return JSON.parse(decrypted);
  } catch (error) {
    console.error('Error decrypting data:', error);
    throw error;
  }
}

/**
 * Create a new KMS key
 */
async function createKey(description = 'Vymera Encryption Key') {
  try {
    const params = {
      Description: description,
      KeyUsage: 'ENCRYPT_DECRYPT',
      Origin: 'AWS_KMS',
      Tags: [
        {
          TagKey: 'Application',
          TagValue: 'Vymera'
        },
        {
          TagKey: 'Environment',
          TagValue: process.env.NODE_ENV || 'development'
        }
      ]
    };
    
    const result = await kms.createKey(params).promise();
    
    return {
      keyId: result.KeyMetadata.KeyId,
      arn: result.KeyMetadata.Arn
    };
  } catch (error) {
    console.error('Error creating KMS key:', error);
    throw error;
  }
}

/**
 * Enable key rotation
 */
async function enableKeyRotation(keyId) {
  try {
    const params = {
      KeyId: keyId
    };
    
    await kms.enableKeyRotation(params).promise();
    
    return { success: true, message: 'Key rotation enabled' };
  } catch (error) {
    console.error('Error enabling key rotation:', error);
    throw error;
  }
}

/**
 * Schedule key deletion
 */
async function scheduleKeyDeletion(keyId, pendingWindowInDays = 30) {
  try {
    const params = {
      KeyId: keyId,
      PendingWindowInDays: pendingWindowInDays
    };
    
    await kms.scheduleKeyDeletion(params).promise();
    
    return { success: true, message: 'Key deletion scheduled' };
  } catch (error) {
    console.error('Error scheduling key deletion:', error);
    throw error;
  }
}

/**
 * Get key metadata
 */
async function getKeyMetadata(keyId) {
  try {
    const params = {
      KeyId: keyId
    };
    
    const result = await kms.describeKey(params).promise();
    
    return result.KeyMetadata;
  } catch (error) {
    console.error('Error getting key metadata:', error);
    throw error;
  }
}

/**
 * List all keys
 */
async function listKeys(limit = 100) {
  try {
    const params = {
      Limit: limit
    };
    
    const result = await kms.listKeys(params).promise();
    
    return result.Keys;
  } catch (error) {
    console.error('Error listing keys:', error);
    throw error;
  }
}

/**
 * Disable a key
 */
async function disableKey(keyId) {
  try {
    const params = {
      KeyId: keyId
    };
    
    await kms.disableKey(params).promise();
    
    return { success: true, message: 'Key disabled' };
  } catch (error) {
    console.error('Error disabling key:', error);
    throw error;
  }
}

/**
 * Enable a key
 */
async function enableKey(keyId) {
  try {
    const params = {
      KeyId: keyId
    };
    
    await kms.enableKey(params).promise();
    
    return { success: true, message: 'Key enabled' };
  } catch (error) {
    console.error('Error enabling key:', error);
    throw error;
  }
}

/**
 * Generate random number using KMS
 */
async function generateRandom(numberOfBytes = 32) {
  try {
    const params = {
      NumberOfBytes: numberOfBytes
    };
    
    const result = await kms.generateRandom(params).promise();
    
    return result.Plaintext;
  } catch (error) {
    console.error('Error generating random number:', error);
    throw error;
  }
}

/**
 * Sign data using KMS
 */
async function signData(message, keyId) {
  try {
    const params = {
      KeyId: keyId,
      Message: Buffer.from(message),
      MessageType: 'RAW',
      SigningAlgorithm: 'RSASSA_PSS_SHA_256'
    };
    
    const result = await kms.sign(params).promise();
    
    return {
      signature: result.Signature,
      signingAlgorithm: result.SigningAlgorithm
    };
  } catch (error) {
    console.error('Error signing data:', error);
    throw error;
  }
}

/**
 * Verify signature using KMS
 */
async function verifySignature(message, signature, keyId) {
  try {
    const params = {
      KeyId: keyId,
      Message: Buffer.from(message),
      Signature: Buffer.from(signature),
      MessageType: 'RAW',
      SigningAlgorithm: 'RSASSA_PSS_SHA_256'
    };
    
    const result = await kms.verify(params).promise();
    
    return {
      valid: result.SignatureValid,
      signingAlgorithm: result.SigningAlgorithm
    };
  } catch (error) {
    console.error('Error verifying signature:', error);
    throw error;
  }
}

module.exports = {
  generateDataKey,
  decryptDataKey,
  encryptData,
  decryptData,
  createKey,
  enableKeyRotation,
  scheduleKeyDeletion,
  getKeyMetadata,
  listKeys,
  disableKey,
  enableKey,
  generateRandom,
  signData,
  verifySignature
};
