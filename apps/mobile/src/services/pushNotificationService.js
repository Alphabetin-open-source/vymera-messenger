import messaging from '@react-native-firebase/messaging';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const FCM_TOKEN_KEY = '@vymera:fcm_token';

class PushNotificationService {
  /**
   * Request notification permissions
   */
  async requestPermissions() {
    try {
      const authStatus = await messaging().requestPermission();
      const enabled =
        authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
        authStatus === messaging.AuthorizationStatus.PROVISIONAL;

      if (enabled) {
        console.log('Notification permissions granted');
        return true;
      } else {
        console.log('Notification permissions denied');
        return false;
      }
    } catch (error) {
      console.error('Failed to request permissions:', error);
      return false;
    }
  }

  /**
   * Get FCM token
   */
  async getFCMToken() {
    try {
      // Check if we have a stored token
      const storedToken = await AsyncStorage.getItem(FCM_TOKEN_KEY);
      if (storedToken) {
        return storedToken;
      }

      // Request new token
      const token = await messaging().getToken();
      if (token) {
        await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
        return token;
      }

      return null;
    } catch (error) {
      console.error('Failed to get FCM token:', error);
      return null;
    }
  }

  /**
   * Register FCM token with backend
   */
  async registerFCMToken(backendUrl, authToken) {
    try {
      const token = await this.getFCMToken();
      if (!token) {
        throw new Error('No FCM token available');
      }

      const response = await fetch(`${backendUrl}/api/notifications/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          token,
          platform: Platform.OS,
        }),
      });

      const data = await response.json();

      if (data.success) {
        console.log('FCM token registered successfully');
        return data;
      }

      throw new Error(data.message || 'Failed to register FCM token');
    } catch (error) {
      console.error('Failed to register FCM token:', error);
      throw error;
    }
  }

  /**
   * Set up message listeners
   */
  async setupMessageListeners() {
    // Foreground message handler
    const unsubscribeForeground = messaging().onMessage(async remoteMessage => {
      console.log('Received message in foreground:', remoteMessage);
      
      // Handle different message types
      if (remoteMessage.data?.type === 'call') {
        // Handle incoming call notification
        this.handleIncomingCall(remoteMessage.data);
      } else if (remoteMessage.data?.type === 'message') {
        // Handle new message notification
        this.handleNewMessage(remoteMessage.data);
      }
    });

    // Background/quit message handler
    messaging().setBackgroundMessageHandler(async remoteMessage => {
      console.log('Received message in background:', remoteMessage);
      
      if (remoteMessage.data?.type === 'call') {
        this.handleIncomingCall(remoteMessage.data);
      }
    });

    // Token refresh listener
    const unsubscribeTokenRefresh = messaging().onTokenRefresh(async newToken => {
      console.log('FCM token refreshed:', newToken);
      await AsyncStorage.setItem(FCM_TOKEN_KEY, newToken);
      
      // Re-register with backend
      // This would need the backend URL and auth token
    });

    return () => {
      unsubscribeForeground();
      unsubscribeTokenRefresh();
    };
  }

  /**
   * Handle incoming call notification
   */
  handleIncomingCall(data) {
    // This would navigate to the IncomingCallScreen
    // For now, just log the data
    console.log('Incoming call:', data);
    
    // You would emit an event or use navigation to show the call screen
    // Example:
    // navigation.navigate('IncomingCall', {
    //   callId: data.callId,
    //   callerId: data.callerId,
    //   callerName: data.callerName,
    //   callType: data.callType,
    // });
  }

  /**
   * Handle new message notification
   */
  handleNewMessage(data) {
    console.log('New message:', data);
    
    // You would emit an event to update the chat list
    // Example:
    // EventEmitter.emit('newMessage', data);
  }

  /**
   * Clear FCM token (for logout)
   */
  async clearFCMToken() {
    try {
      await AsyncStorage.removeItem(FCM_TOKEN_KEY);
      await messaging().deleteToken();
    } catch (error) {
      console.error('Failed to clear FCM token:', error);
    }
  }

  /**
   * Check if notifications are enabled
   */
  async areNotificationsEnabled() {
    try {
      const authStatus = await messaging().hasPermission();
      return (
        authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
        authStatus === messaging.AuthorizationStatus.PROVISIONAL
      );
    } catch (error) {
      return false;
    }
  }

  /**
   * Subscribe to a topic
   */
  async subscribeToTopic(topic) {
    try {
      await messaging().subscribeToTopic(topic);
      console.log(`Subscribed to topic: ${topic}`);
    } catch (error) {
      console.error('Failed to subscribe to topic:', error);
    }
  }

  /**
   * Unsubscribe from a topic
   */
  async unsubscribeFromTopic(topic) {
    try {
      await messaging().unsubscribeFromTopic(topic);
      console.log(`Unsubscribed from topic: ${topic}`);
    } catch (error) {
      console.error('Failed to unsubscribe from topic:', error);
    }
  }
}

export default new PushNotificationService();
