import * as SecureStore from 'expo-secure-store';
import { v4 as uuidv4 } from 'uuid';

const VERIFICATION_KEY = '@vymera:verification_keys';

class KeyVerificationService {
  constructor() {
    this.verifications = new Map();
  }

  /**
   * Generate SAS (Short Authentication String) for key verification
   */
  async generateSAS(otherPublicKey) {
    try {
      // Get local device keys
      const deviceService = require('./deviceService').default;
      const localKeys = await deviceService.getDeviceKeys();
      
      if (!localKeys) {
        throw new Error('Device keys not available');
      }

      // Combine both public keys to generate SAS
      const combinedKeys = localKeys.publicKey + otherPublicKey;
      
      // Generate a 6-digit SAS number
      const hash = this.simpleHash(combinedKeys);
      const sas = hash % 1000000;
      
      return {
        sas: sas.toString().padStart(6, '0'),
        verificationId: uuidv4(),
      };
    } catch (error) {
      console.error('Failed to generate SAS:', error);
      throw error;
    }
  }

  /**
   * Simple hash function for SAS generation (use proper crypto in production)
   */
  simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash);
  }

  /**
   * Generate QR code data for key verification
   */
  async generateQRCode() {
    try {
      const deviceService = require('./deviceService').default;
      const localKeys = await deviceService.getDeviceKeys();
      
      if (!localKeys) {
        throw new Error('Device keys not available');
      }

      const qrData = {
        type: 'key_verification',
        publicKey: localKeys.publicKey,
        keyId: localKeys.keyId,
        timestamp: Date.now(),
      };

      return {
        qrData: JSON.stringify(qrData),
        verificationId: uuidv4(),
      };
    } catch (error) {
      console.error('Failed to generate QR code:', error);
      throw error;
    }
  }

  /**
   * Verify QR code data
   */
  async verifyQRCode(qrDataString) {
    try {
      const qrData = JSON.parse(qrDataString);
      
      if (qrData.type !== 'key_verification') {
        throw new Error('Invalid QR code type');
      }

      // Store verification for later confirmation
      const verificationId = uuidv4();
      this.verifications.set(verificationId, {
        otherPublicKey: qrData.publicKey,
        otherKeyId: qrData.keyId,
        status: 'pending',
        timestamp: Date.now(),
      });

      return {
        verificationId,
        otherKeyId: qrData.keyId,
      };
    } catch (error) {
      console.error('Failed to verify QR code:', error);
      throw error;
    }
  }

  /**
   * Confirm SAS verification
   */
  async confirmSASVerification(verificationId, confirmed) {
    try {
      const verification = this.verifications.get(verificationId);
      
      if (!verification) {
        throw new Error('Verification not found');
      }

      verification.status = confirmed ? 'verified' : 'failed';
      verification.confirmedAt = Date.now();

      // Save verified keys
      if (confirmed) {
        await this.saveVerifiedKey(verification.otherPublicKey, verification.otherKeyId);
      }

      this.verifications.delete(verificationId);

      return {
        success: true,
        status: verification.status,
      };
    } catch (error) {
      console.error('Failed to confirm SAS verification:', error);
      throw error;
    }
  }

  /**
   * Save verified key
   */
  async saveVerifiedKey(publicKey, keyId) {
    try {
      const verifiedKeysJson = await SecureStore.getItemAsync(VERIFICATION_KEY);
      const verifiedKeys = verifiedKeysJson ? JSON.parse(verifiedKeysJson) : [];

      const keyEntry = {
        publicKey,
        keyId,
        verifiedAt: new Date().toISOString(),
      };

      // Check if already verified
      const existingIndex = verifiedKeys.findIndex(k => k.keyId === keyId);
      if (existingIndex >= 0) {
        verifiedKeys[existingIndex] = keyEntry;
      } else {
        verifiedKeys.push(keyEntry);
      }

      await SecureStore.setItemAsync(VERIFICATION_KEY, JSON.stringify(verifiedKeys));
    } catch (error) {
      console.error('Failed to save verified key:', error);
    }
  }

  /**
   * Get all verified keys
   */
  async getVerifiedKeys() {
    try {
      const verifiedKeysJson = await SecureStore.getItemAsync(VERIFICATION_KEY);
      return verifiedKeysJson ? JSON.parse(verifiedKeysJson) : [];
    } catch (error) {
      console.error('Failed to get verified keys:', error);
      return [];
    }
  }

  /**
   * Check if a key is verified
   */
  async isKeyVerified(keyId) {
    try {
      const verifiedKeys = await this.getVerifiedKeys();
      return verifiedKeys.some(k => k.keyId === keyId);
    } catch (error) {
      return false;
    }
  }

  /**
   * Revoke verification for a key
   */
  async revokeVerification(keyId) {
    try {
      const verifiedKeysJson = await SecureStore.getItemAsync(VERIFICATION_KEY);
      const verifiedKeys = verifiedKeysJson ? JSON.parse(verifiedKeysJson) : [];

      const filteredKeys = verifiedKeys.filter(k => k.keyId !== keyId);
      await SecureStore.setItemAsync(VERIFICATION_KEY, JSON.stringify(filteredKeys));

      return { success: true };
    } catch (error) {
      console.error('Failed to revoke verification:', error);
      throw error;
    }
  }

  /**
   * Clear all verified keys
   */
  async clearVerifiedKeys() {
    try {
      await SecureStore.deleteItemAsync(VERIFICATION_KEY);
      this.verifications.clear();
    } catch (error) {
      console.error('Failed to clear verified keys:', error);
    }
  }
}

export default new KeyVerificationService();
