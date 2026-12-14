const { AccessToken, RoomServiceClient, E2EEOptions } = require('livekit-server-sdk');

// LiveKit server configuration
const LIVEKIT_URL = process.env.LIVEKIT_URL || 'http://localhost:7350';
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || 'devkey';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || 'secret';

class LiveKitService {
  constructor() {
    this.roomService = new RoomServiceClient(
      LIVEKIT_URL,
      LIVEKIT_API_KEY,
      LIVEKIT_API_SECRET
    );
  }

  /**
   * Generate access token for a user to join a room with E2EE
   */
  createAccessToken(userId, userName, roomName, enableE2EE = true) {
    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity: userId,
      name: userName,
    });

    const grants = {
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    };

    // Add E2EE grant if enabled
    if (enableE2EE) {
      grants.canPublishE2EE = true;
      grants.canSubscribeE2EE = true;
    }

    token.addGrant(grants);

    return token.toJwt();
  }

  /**
   * Create a new room for a call with E2EE enabled
   */
  async createRoom(roomName, options = {}) {
    try {
      const roomOptions = {
        name: roomName,
        emptyTimeout: 10 * 60, // 10 minutes
        maxParticipants: 2, // 1-on-1 call
        e2ee: options.enableE2EE || true, // Enable E2EE by default
        ...options,
      };

      const room = await this.roomService.createRoom(roomOptions);

      return {
        roomId: room.sid,
        roomName: room.name,
        e2eeEnabled: room.e2ee,
      };
    } catch (error) {
      console.error('Failed to create LiveKit room:', error);
      throw error;
    }
  }

  /**
   * Get room information
   */
  async getRoom(roomName) {
    try {
      const room = await this.roomService.getRoom(roomName);
      return {
        roomId: room.sid,
        roomName: room.name,
        numParticipants: room.numParticipants,
        maxParticipants: room.maxParticipants,
      };
    } catch (error) {
      console.error('Failed to get LiveKit room:', error);
      return null;
    }
  }

  /**
   * List participants in a room
   */
  async listParticipants(roomName) {
    try {
      const participants = await this.roomService.listParticipants(roomName);
      return participants.map(p => ({
        identity: p.identity,
        name: p.name,
        state: p.state,
        tracks: p.tracks,
      }));
    } catch (error) {
      console.error('Failed to list participants:', error);
      return [];
    }
  }

  /**
   * Remove a participant from a room
   */
  async removeParticipant(roomName, participantId) {
    try {
      await this.roomService.removeParticipant(roomName, participantId);
      return true;
    } catch (error) {
      console.error('Failed to remove participant:', error);
      return false;
    }
  }

  /**
   * Delete a room
   */
  async deleteRoom(roomName) {
    try {
      await this.roomService.deleteRoom(roomName);
      return true;
    } catch (error) {
      console.error('Failed to delete room:', error);
      return false;
    }
  }

  /**
   * Generate a unique room name for a call between two users
   */
  generateCallRoomName(user1Id, user2Id) {
    const sortedIds = [user1Id, user2Id].sort();
    return `call_${sortedIds[0]}_${sortedIds[1]}`;
  }

  /**
   * Check if a room exists and is active
   */
  async isRoomActive(roomName) {
    const room = await this.getRoom(roomName);
    return room && room.numParticipants > 0;
  }
}

// Export singleton instance
const livekitService = new LiveKitService();

module.exports = livekitService;
