import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { v4 as uuidv4 } from 'uuid';

const BACKUP_KEY = '@vymera:key_backup';
const BACKUP_PASSWORD_KEY = '@vymera:backup_password';

class KeyBackupService {
  constructor() {
    this.backupData = null;
  }

  /**
   * Create backup of encryption keys
   */
  async createBackup(password) {
    try {
      const deviceService = require('./deviceService').default;
      const deviceKeys = await deviceService.getDeviceKeys();
      
      if (!deviceKeys) {
        throw new Error('Device keys not available');
      }

      // Generate backup ID
      const backupId = uuidv4();
      
      // Encrypt backup data with password (simple XOR for demo, use proper encryption in production)
      const encryptedData = this.encryptWithPassword(JSON.stringify(deviceKeys), password);
      
      const backup = {
        backupId,
        encryptedData,
        createdAt: new Date().toISOString(),
        version: '1.0',
      };

      // Save backup
      await AsyncStorage.setItem(BACKUP_KEY, JSON.stringify(backup));
      this.backupData = backup;

      return {
        success: true,
        backupId,
        createdAt: backup.createdAt,
      };
    } catch (error) {
      console.error('Failed to create backup:', error);
      throw error;
    }
  }

  /**
   * Restore backup from password
   */
  async restoreBackup(password) {
    try {
      const backupJson = await AsyncStorage.getItem(BACKUP_KEY);
      
      if (!backupJson) {
        throw new Error('No backup found');
      }

      const backup = JSON.parse(backupJson);
      
      // Decrypt backup data
      const decryptedData = this.decryptWithPassword(backup.encryptedData, password);
      const deviceKeys = JSON.parse(decryptedData);

      // Restore device keys
      const deviceService = require('./deviceService').default;
      await SecureStore.setItemAsync(
        '@vymera:device_keys',
        JSON.stringify(deviceKeys)
      );

      return {
        success: true,
        backupId: backup.backupId,
        restoredAt: new Date().toISOString(),
      };
    } catch (error) {
      console.error('Failed to restore backup:', error);
      throw error;
    }
  }

  /**
   * Simple encryption with password (use proper encryption in production)
   */
  encryptWithPassword(data, password) {
    let encrypted = '';
    for (let i = 0; i < data.length; i++) {
      encrypted += String.fromCharCode(
        data.charCodeAt(i) ^ password.charCodeAt(i % password.length)
      );
    }
    return btoa(encrypted); // Base64 encode
  }

  /**
   * Simple decryption with password (use proper encryption in production)
   */
  decryptWithPassword(encryptedData, password) {
    const encrypted = atob(encryptedData); // Base64 decode
    let decrypted = '';
    for (let i = 0; i < encrypted.length; i++) {
      decrypted += String.fromCharCode(
        encrypted.charCodeAt(i) ^ password.charCodeAt(i % password.length)
      );
    }
    return decrypted;
  }

  /**
   * Check if backup exists
   */
  async hasBackup() {
    try {
      const backupJson = await AsyncStorage.getItem(BACKUP_KEY);
      return !!backupJson;
    } catch (error) {
      return false;
    }
  }

  /**
   * Get backup info
   */
  async getBackupInfo() {
    try {
      const backupJson = await AsyncStorage.getItem(BACKUP_KEY);
      
      if (!backupJson) {
        return null;
      }

      const backup = JSON.parse(backupJson);
      
      return {
        backupId: backup.backupId,
        createdAt: backup.createdAt,
        version: backup.version,
      };
    } catch (error) {
      console.error('Failed to get backup info:', error);
      return null;
    }
  }

  /**
   * Delete backup
   */
  async deleteBackup() {
    try {
      await AsyncStorage.removeItem(BACKUP_KEY);
      this.backupData = null;
      return { success: true };
    } catch (error) {
      console.error('Failed to delete backup:', error);
      throw error;
    }
  }

  /**
   * Export backup to cloud (for multi-device sync)
   */
  async exportToCloud(backendUrl, authToken) {
    try {
      const backupJson = await AsyncStorage.getItem(BACKUP_KEY);
      
      if (!backupJson) {
        throw new Error('No backup found');
      }

      const backup = JSON.parse(backupJson);

      const response = await fetch(`${backendUrl}/api/keys/backup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify(backup),
      });

      const data = await response.json();

      if (data.success) {
        return {
          success: true,
          cloudBackupId: data.backupId,
        };
      }

      throw new Error(data.message || 'Failed to export backup');
    } catch (error) {
      console.error('Failed to export backup to cloud:', error);
      throw error;
    }
  }

  /**
   * Import backup from cloud (for multi-device sync)
   */
  async importFromCloud(backendUrl, authToken, cloudBackupId, password) {
    try {
      const response = await fetch(`${backendUrl}/api/keys/backup/${cloudBackupId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${authToken}`,
        },
      });

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.message || 'Failed to import backup');
      }

      // Save backup locally
      await AsyncStorage.setItem(BACKUP_KEY, JSON.stringify(data.backup));

      // Restore from password
      return await this.restoreBackup(password);
    } catch (error) {
      console.error('Failed to import backup from cloud:', error);
      throw error;
    }
  }

  /**
   * Verify backup password
   */
  async verifyBackupPassword(password) {
    try {
      const backupJson = await AsyncStorage.getItem(BACKUP_KEY);
      
      if (!backupJson) {
        throw new Error('No backup found');
      }

      const backup = JSON.parse(backupJson);
      
      try {
        // Try to decrypt with the provided password
        const decryptedData = this.decryptWithPassword(backup.encryptedData, password);
        JSON.parse(decryptedData); // Verify it's valid JSON
        
        return { valid: true };
      } catch (error) {
        return { valid: false };
      }
    } catch (error) {
      console.error('Failed to verify backup password:', error);
      return { valid: false };
    }
  }

  /**
   * Change backup password
   */
  async changeBackupPassword(oldPassword, newPassword) {
    try {
      // Verify old password
      const verification = await this.verifyBackupPassword(oldPassword);
      
      if (!verification.valid) {
        throw new Error('Invalid old password');
      }

      // Get current backup
      const backupJson = await AsyncStorage.getItem(BACKUP_KEY);
      const backup = JSON.parse(backupJson);

      // Decrypt with old password
      const decryptedData = this.decryptWithPassword(backup.encryptedData, oldPassword);

      // Encrypt with new password
      const newEncryptedData = this.encryptWithPassword(decryptedData, newPassword);

      // Update backup
      backup.encryptedData = newEncryptedData;
      backup.updatedAt = new Date().toISOString();

      await AsyncStorage.setItem(BACKUP_KEY, JSON.stringify(backup));

      return { success: true };
    } catch (error) {
      console.error('Failed to change backup password:', error);
      throw error;
    }
  }
}

export default new KeyBackupService();
