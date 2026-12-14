const sdk = require('matrix-js-sdk');
const { ClientEvent, RoomEvent } = sdk;

// Matrix homeserver configuration
const MATRIX_HOMESERVER = process.env.MATRIX_HOMESERVER || 'https://matrix.org';

class MatrixService {
  constructor() {
    this.clients = new Map(); // Store Matrix clients by user ID
  }

  /**
   * Initialize or get existing Matrix client for a user
   */
  async getClient(user) {
    const userId = user?.id || user?._id;
    if (!userId) {
      throw new Error('Invalid user object');
    }

    // Check if client already exists for this user
    if (this.clients.has(userId)) {
      return this.clients.get(userId);
    }

    try {
      // Create temporary client for login
      const tempClient = sdk.createClient({
        baseUrl: MATRIX_HOMESERVER,
      });

      // Login with username/password
      const response = await tempClient.loginRequest({
        type: 'm.login.password',
        identifier: {
          type: 'm.id.user',
          user: user.username || user.email?.split('@')[0] || `user_${userId}`,
        },
        password: user.matrixPassword || user.password || 'default_password',
        initial_device_display_name: 'Vymera Backend',
      });

      // Create new client with credentials
      const client = sdk.createClient({
        baseUrl: MATRIX_HOMESERVER,
        accessToken: response.access_token,
        userId: response.user_id,
        deviceId: response.device_id,
      });

      // Initialize E2EE with Rust crypto
      await client.initRustCrypto({
        useIndexedDB: false, // Node.js doesn't have IndexedDB
      });

      // Start the client
      await client.startClient({ initialSyncLimit: 10 });

      // Store the client
      this.clients.set(userId, client);

      return client;
    } catch (error) {
      console.error('Failed to initialize Matrix client:', error);
      throw error;
    }
  }

  /**
   * Create a new Matrix room for a chat
   */
  async createRoom(creator, participants) {
    // No homeserver is configured in this deployment. Skipping avoids a
    // failed Matrix login on every new chat (the chat itself is stored locally).
    if (process.env.MATRIX_ENABLED !== 'true') {
      return { matrixRoomId: null };
    }
    try {
      const client = await this.getClient(creator);

      // Convert participant user IDs to Matrix user IDs
      const inviteUserIds = participants.map(p => 
        this.formatMatrixUserId(p.username || p.email?.split('@')[0] || `user_${p._id}`)
      );

      const room = await client.createRoom({
        preset: 'trusted_private_chat',
        invite: inviteUserIds,
        enable_encryption: true, // Enable E2EE for the room
      });

      return {
        roomId: room.room_id,
        matrixRoomId: room.room_id,
      };
    } catch (error) {
      console.error('Failed to create Matrix room:', error);
      throw error;
    }
  }

  /**
   * Send a message via Matrix
   */
  async sendMessage(user, roomId, content) {
    try {
      const client = await this.getClient(user);

      await client.sendEvent(roomId, 'm.room.message', {
        msgtype: 'm.text',
        body: content,
      });

      return true;
    } catch (error) {
      console.error('Failed to send Matrix message:', error);
      return false;
    }
  }

  /**
   * Join a Matrix room
   */
  async joinRoom(user, roomId) {
    try {
      const client = await this.getClient(user);
      await client.joinRoom(roomId);
      return true;
    } catch (error) {
      console.error('Failed to join Matrix room:', error);
      return false;
    }
  }

  /**
   * Mark messages as read in Matrix
   */
  async markAsRead(user, roomId, eventId) {
    try {
      const client = await this.getClient(user);
      await client.sendReadReceipt(roomId, eventId);
      return true;
    } catch (error) {
      console.error('Failed to mark message as read:', error);
      return false;
    }
  }

  /**
   * Get messages from a Matrix room
   */
  async getRoomMessages(user, roomId) {
    try {
      const client = await this.getClient(user);
      const room = client.getRoom(roomId);
      
      if (!room) {
        return [];
      }

      return room.timeline
        .filter(event => event.getType() === 'm.room.message')
        .map(event => ({
          _id: event.getId(),
          content: event.getContent().body,
          sender: {
            _id: event.getSender(),
          },
          status: 'read', // Matrix messages are encrypted and delivered
          timestamp: event.getDate()?.getTime() || Date.now(),
          encrypted: true,
        }));
    } catch (error) {
      console.error('Failed to get Matrix room messages:', error);
      return [];
    }
  }

  /**
   * Format a regular user ID to Matrix user ID format
   */
  formatMatrixUserId(username) {
    // Remove any special characters and ensure it's a valid Matrix username
    const cleanUsername = username.replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
    return `@${cleanUsername}:${MATRIX_HOMESERVER.replace('https://', '').replace('http://', '')}`;
  }

  /**
   * Clean up client for a user (call when user logs out)
   */
  async cleanupClient(userId) {
    if (this.clients.has(userId)) {
      const client = this.clients.get(userId);
      client.stopClient();
      this.clients.delete(userId);
    }
  }

  /**
   * Clean up all clients (call on server shutdown)
   */
  async cleanupAll() {
    for (const [userId, client] of this.clients.entries()) {
      client.stopClient();
    }
    this.clients.clear();
  }
}

// Export singleton instance
const matrixService = new MatrixService();

module.exports = matrixService;
