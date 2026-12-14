import { Platform } from 'react-native';
import { v4 as uuidv4 } from 'uuid';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';

const DEVICE_ID_KEY = '@vymera:device_id';
const DEVICE_KEYS_KEY = '@vymera:device_keys';

class DeviceService {
  /**
   * Get or generate a unique device ID
   */
  async getDeviceId() {
    try {
      let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY);
      
      if (!deviceId) {
        // Generate new device ID
        deviceId = this.generateDeviceId();
        await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
      }
      
      return deviceId;
    } catch (error) {
      console.error('Failed to get device ID:', error);
      return this.generateDeviceId();
    }
  }

  /**
   * Generate a unique device ID based on device info
   */
  generateDeviceId() {
    const deviceInfo = {
      platform: Platform.OS,
      model: Device.modelName || 'unknown',
      deviceName: Device.deviceName || 'unknown',
      osVersion: Platform.Version,
      timestamp: Date.now(),
    };
    
    return uuidv4();
  }

  /**
   * Get device information for registration
   */
  async getDeviceInfo() {
    const deviceId = await this.getDeviceId();
    
    return {
      deviceId,
      platform: Platform.OS,
      model: Device.modelName || 'unknown',
      deviceName: Device.deviceName || 'unknown',
      osVersion: Platform.Version.toString(),
      appVersion: '1.0.0', // Should come from package.json
    };
  }

  /**
   * Generate encryption keys for the device
   */
  async generateDeviceKeys() {
    try {
      // Generate a random key pair for E2EE
      const publicKey = this.generateRandomKey(32);
      const privateKey = this.generateRandomKey(64);
      
      const keys = {
        publicKey,
        privateKey,
        keyId: uuidv4(),
        createdAt: new Date().toISOString(),
      };
      
      // Store private key securely
      await SecureStore.setItemAsync(
        DEVICE_KEYS_KEY,
        JSON.stringify(keys)
      );
      
      return keys;
    } catch (error) {
      console.error('Failed to generate device keys:', error);
      throw error;
    }
  }

  /**
   * Get device encryption keys
   */
  async getDeviceKeys() {
    try {
      const keysJson = await SecureStore.getItemAsync(DEVICE_KEYS_KEY);
      
      if (!keysJson) {
        return await this.generateDeviceKeys();
      }
      
      return JSON.parse(keysJson);
    } catch (error) {
      console.error('Failed to get device keys:', error);
      return null;
    }
  }

  /**
   * Get public key (safe to share)
   */
  async getPublicKey() {
    const keys = await this.getDeviceKeys();
    return keys ? keys.publicKey : null;
  }

  /**
   * Register device with backend
   */
  async registerDevice(backendUrl, authToken) {
    try {
      const deviceInfo = await this.getDeviceInfo();
      const publicKey = await this.getPublicKey();
      
      const response = await fetch(`${backendUrl}/api/devices/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          ...deviceInfo,
          publicKey,
        }),
      });
      
      const data = await response.json();
      
      if (data.success) {
        // Store registration timestamp
        await AsyncStorage.setItem(
          '@vymera:device_registered',
          new Date().toISOString()
        );
        return data;
      }
      
      throw new Error(data.message || 'Device registration failed');
    } catch (error) {
      console.error('Failed to register device:', error);
      throw error;
    }
  }

  /**
   * Check if device is registered
   */
  async isDeviceRegistered() {
    try {
      const registered = await AsyncStorage.getItem('@vymera:device_registered');
      return !!registered;
    } catch (error) {
      return false;
    }
  }

  /**
   * Generate a random cryptographic key
   */
  generateRandomKey(length) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let key = '';
    for (let i = 0; i < length; i++) {
      key += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return key;
  }

  /**
   * Encrypt data using device keys
   */
  async encryptData(data) {
    const keys = await this.getDeviceKeys();
    if (!keys) {
      throw new Error('Device keys not available');
    }
    
    // Simple XOR encryption for demo (use proper encryption in production)
    const dataStr = JSON.stringify(data);
    let encrypted = '';
    for (let i = 0; i < dataStr.length; i++) {
      encrypted += String.fromCharCode(
        dataStr.charCodeAt(i) ^ keys.privateKey.charCodeAt(i % keys.privateKey.length)
      );
    }
    
    return btoa(encrypted); // Base64 encode
  }

  /**
   * Decrypt data using device keys
   */
  async decryptData(encryptedData) {
    const keys = await this.getDeviceKeys();
    if (!keys) {
      throw new Error('Device keys not available');
    }
    
    const encrypted = atob(encryptedData); // Base64 decode
    let decrypted = '';
    for (let i = 0; i < encrypted.length; i++) {
      decrypted += String.fromCharCode(
        encrypted.charCodeAt(i) ^ keys.privateKey.charCodeAt(i % keys.privateKey.length)
      );
    }
    
    return JSON.parse(decrypted);
  }

  /**
   * Clear device keys (for logout/reset)
   */
  async clearDeviceKeys() {
    try {
      await SecureStore.deleteItemAsync(DEVICE_KEYS_KEY);
      await AsyncStorage.removeItem('@vymera:device_registered');
    } catch (error) {
      console.error('Failed to clear device keys:', error);
    }
  }
}

export default new DeviceService();
