// livekit-client is lazy-loaded on first use so a failure in the SDK
// can never crash the app at startup.
const loadLiveKit = () => {
  try {
    return require('livekit-client');
  } catch (e) {
    console.warn('livekit-client unavailable:', e.message);
    return null;
  }
};

class LiveKitService {
  constructor() {
    this.room = null;
    this.localParticipant = null;
    this.remoteParticipants = new Map();
    this.listeners = new Map();
    this.e2eeManager = null;
    this.e2eeEnabled = false;
  }

  /**
   * Connect to a LiveKit room with E2EE support
   */
  async connect(url, token, options = {}) {
    try {
      const lk = loadLiveKit();
      if (!lk) {
        return { success: false, error: 'LiveKit SDK unavailable' };
      }
      const { Room, RoomEvent, E2EEManager } = lk;
      this._RoomEvent = RoomEvent;

      this.room = new Room({
        e2ee: options.enableE2EE || false,
      });

      // Set up E2EE if enabled
      if (options.enableE2EE) {
        this.e2eeManager = new E2EEManager();
        this.e2eeEnabled = true;
      }
      
      // Set up event listeners
      this.setupRoomListeners();
      
      // Connect to the room
      await this.room.connect(url, token, {
        autoSubscribe: true,
        adaptiveStream: true,
        dynacast: true,
        ...options,
      });
      
      this.localParticipant = this.room.localParticipant;
      
      // Enable E2EE if configured
      if (this.e2eeEnabled && this.e2eeManager) {
        await this.e2eeManager.enable(this.room);
      }
      
      return {
        success: true,
        room: this.room,
        localParticipant: this.localParticipant,
        e2eeEnabled: this.e2eeEnabled,
      };
    } catch (error) {
      console.error('Failed to connect to LiveKit room:', error);
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * Set up room event listeners
   */
  setupRoomListeners() {
    if (!this.room || !this._RoomEvent) return;
    const RoomEvent = this._RoomEvent;

    // Participant connected
    this.room.on(RoomEvent.ParticipantConnected, (participant) => {
      this.remoteParticipants.set(participant.identity, participant);
      this.emit('participantConnected', participant);
    });

    // Participant disconnected
    this.room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      this.remoteParticipants.delete(participant.identity);
      this.emit('participantDisconnected', participant);
    });

    // Track subscribed
    this.room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      this.emit('trackSubscribed', { track, publication, participant });
    });

    // Track unsubscribed
    this.room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      this.emit('trackUnsubscribed', { track, publication, participant });
    });

    // Connection quality
    this.room.on(RoomEvent.ConnectionQualityChanged, (quality) => {
      this.emit('connectionQualityChanged', quality);
    });

    // Room disconnected
    this.room.on(RoomEvent.Disconnected, () => {
      this.emit('disconnected');
    });

    // Reconnecting
    this.room.on(RoomEvent.Reconnecting, () => {
      this.emit('reconnecting');
    });

    // Reconnected
    this.room.on(RoomEvent.Reconnected, () => {
      this.emit('reconnected');
    });
  }

  /**
   * Enable/disable camera
   */
  async setCameraEnabled(enabled) {
    if (!this.localParticipant) return false;

    try {
      if (enabled) {
        await this.localParticipant.setCameraEnabled(true);
      } else {
        this.localParticipant.setCameraEnabled(false);
      }
      return true;
    } catch (error) {
      console.error('Failed to set camera:', error);
      return false;
    }
  }

  /**
   * Enable/disable microphone
   */
  async setMicrophoneEnabled(enabled) {
    if (!this.localParticipant) return false;

    try {
      if (enabled) {
        await this.localParticipant.setMicrophoneEnabled(true);
      } else {
        this.localParticipant.setMicrophoneEnabled(false);
      }
      return true;
    } catch (error) {
      console.error('Failed to set microphone:', error);
      return false;
    }
  }

  /**
   * Switch camera (front/back)
   */
  async switchCamera() {
    if (!this.localParticipant) return false;

    try {
      const lk = loadLiveKit();
      const videoTrack = this.localParticipant.getTrack(lk.Track.Source.Camera);
      if (videoTrack) {
        await videoTrack.restartTrack();
        return true;
      }
      return false;
    } catch (error) {
      console.error('Failed to switch camera:', error);
      return false;
    }
  }

  /**
   * Enable/disable speaker
   */
  async setSpeakerEnabled(enabled) {
    if (!this.room) return false;

    try {
      this.room.setSpeakerEnabled(enabled);
      return true;
    } catch (error) {
      console.error('Failed to set speaker:', error);
      return false;
    }
  }

  /**
   * Get remote participant
   */
  getRemoteParticipant(identity) {
    return this.remoteParticipants.get(identity);
  }

  /**
   * Get all remote participants
   */
  getRemoteParticipants() {
    return Array.from(this.remoteParticipants.values());
  }

  /**
   * Disconnect from room
   */
  async disconnect() {
    if (this.room) {
      await this.room.disconnect();
      this.room = null;
      this.localParticipant = null;
      this.remoteParticipants.clear();
    }
  }

  /**
   * Add event listener
   */
  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
  }

  /**
   * Remove event listener
   */
  off(event, callback) {
    if (this.listeners.has(event)) {
      const callbacks = this.listeners.get(event);
      const index = callbacks.indexOf(callback);
      if (index > -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  /**
   * Emit event
   */
  emit(event, data) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).forEach(callback => callback(data));
    }
  }

  /**
   * Check if connected
   */
  isConnected() {
    return this.room && this.room.state === 'connected';
  }

  /**
   * Get connection quality
   */
  getConnectionQuality() {
    if (!this.room) return 'unknown';
    return this.room.connectionQuality;
  }
}

export default new LiveKitService();
