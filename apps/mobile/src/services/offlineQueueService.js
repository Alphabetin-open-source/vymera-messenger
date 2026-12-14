import AsyncStorage from '@react-native-async-storage/async-storage';
import { v4 as uuidv4 } from 'uuid';

const OFFLINE_QUEUE_KEY = '@vymera:offline_queue';

class OfflineQueueService {
  constructor() {
    this.queue = [];
    this.isProcessing = false;
  }

  /**
   * Load queue from storage
   */
  async loadQueue() {
    try {
      const queueJson = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
      if (queueJson) {
        this.queue = JSON.parse(queueJson);
      }
    } catch (error) {
      console.error('Failed to load offline queue:', error);
      this.queue = [];
    }
  }

  /**
   * Save queue to storage
   */
  async saveQueue() {
    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(this.queue));
    } catch (error) {
      console.error('Failed to save offline queue:', error);
    }
  }

  /**
   * Add item to queue
   */
  async addItem(type, data, priority = 'normal') {
    const item = {
      id: uuidv4(),
      type,
      data,
      priority,
      timestamp: Date.now(),
      retryCount: 0,
    };

    this.queue.push(item);
    await this.saveQueue();

    return item.id;
  }

  /**
   * Add message to queue
   */
  async addMessage(messageData) {
    return this.addItem('message', messageData, 'high');
  }

  /**
   * Add call action to queue
   */
  async addCallAction(callData) {
    return this.addItem('call', callData, 'high');
  }

  /**
   * Process queue when online
   */
  async processQueue(backendUrl, authToken) {
    if (this.isProcessing || this.queue.length === 0) {
      return;
    }

    this.isProcessing = true;

    try {
      // Sort by priority (high first) and timestamp
      const sortedQueue = [...this.queue].sort((a, b) => {
        if (a.priority !== b.priority) {
          return a.priority === 'high' ? -1 : 1;
        }
        return a.timestamp - b.timestamp;
      });

      for (const item of sortedQueue) {
        try {
          await this.processItem(item, backendUrl, authToken);
          
          // Remove processed item
          this.queue = this.queue.filter(i => i.id !== item.id);
          await this.saveQueue();
        } catch (error) {
          console.error(`Failed to process item ${item.id}:`, error);
          
          // Increment retry count
          item.retryCount++;
          
          // Remove if max retries exceeded
          if (item.retryCount >= 3) {
            this.queue = this.queue.filter(i => i.id !== item.id);
            await this.saveQueue();
          }
        }
      }
    } catch (error) {
      console.error('Error processing queue:', error);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Process individual queue item
   */
  async processItem(item, backendUrl, authToken) {
    switch (item.type) {
      case 'message':
        await this.processMessage(item.data, backendUrl, authToken);
        break;
      case 'call':
        await this.processCallAction(item.data, backendUrl, authToken);
        break;
      default:
        console.log(`Unknown item type: ${item.type}`);
    }
  }

  /**
   * Process queued message
   */
  async processMessage(messageData, backendUrl, authToken) {
    const response = await fetch(`${backendUrl}/api/chats/${messageData.chatId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
      },
      body: JSON.stringify(messageData),
    });

    if (!response.ok) {
      throw new Error('Failed to send message');
    }

    const data = await response.json();
    return data;
  }

  /**
   * Process queued call action
   */
  async processCallAction(callData, backendUrl, authToken) {
    let endpoint;
    switch (callData.action) {
      case 'start':
        endpoint = `${backendUrl}/api/chats/${callData.chatId}/call/start`;
        break;
      case 'answer':
        endpoint = `${backendUrl}/api/chats/${callData.chatId}/call/answer`;
        break;
      case 'end':
        endpoint = `${backendUrl}/api/chats/${callData.chatId}/call/end`;
        break;
      default:
        throw new Error('Unknown call action');
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
      },
      body: JSON.stringify(callData),
    });

    if (!response.ok) {
      throw new Error('Failed to process call action');
    }

    const data = await response.json();
    return data;
  }

  /**
   * Get queue size
   */
  getQueueSize() {
    return this.queue.length;
  }

  /**
   * Get queue by type
   */
  getQueueByType(type) {
    return this.queue.filter(item => item.type === type);
  }

  /**
   * Clear queue
   */
  async clearQueue() {
    this.queue = [];
    await this.saveQueue();
  }

  /**
   * Remove specific item
   */
  async removeItem(itemId) {
    this.queue = this.queue.filter(item => item.id !== itemId);
    await this.saveQueue();
  }
}

export default new OfflineQueueService();
