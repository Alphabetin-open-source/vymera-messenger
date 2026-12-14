// react-native-webrtc is lazy-loaded so a missing native module can never
// crash the app at startup.
let webrtc = null;
const loadWebRTC = () => {
  if (webrtc) return webrtc;
  try {
    webrtc = require('react-native-webrtc');
    return webrtc;
  } catch (e) {
    console.warn('react-native-webrtc unavailable:', e.message);
    return null;
  }
};

// STUN alone fails on many Indian mobile NATs. Include public TURN so
// voice/video can finish ICE instead of sitting on "Connecting".
let ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:80?transport=tcp',
        'turn:openrelay.metered.ca:443',
        'turns:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 4,
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
};

const QUALITY_TIERS = [
  { name: 'high', scale: 1, maxBitrate: 900000, maxFramerate: 24 },
  { name: 'medium', scale: 1.5, maxBitrate: 400000, maxFramerate: 20 },
  { name: 'low', scale: 2.5, maxBitrate: 150000, maxFramerate: 15 },
];

class WebRTCService {
  constructor() {
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pendingCandidates = [];
    this.pendingAnswer = null;
    this.hasRemoteDescription = false;
    this.handlers = {};
    this.sendSignal = null;
    this.iceRestarts = 0;
    this.localCandidates = [];
    this.screenListening = false;
    this.holdSignals = false;
    this.preparedVideo = null;
    this.makingOffer = false;
    this.qualityTier = 0;
    this.qualityTimer = null;
    this.lastStats = null;
    this.iceConfigPromise = null;
  }

  async refreshIceServers() {
    if (this.iceConfigPromise) return this.iceConfigPromise;
    this.iceConfigPromise = (async () => {
      try {
        const api = require('./api').default;
        const res = await api.get('/calls/ice-servers');
        if (res?.iceServers?.length) {
          ICE_CONFIG = {
            iceServers: res.iceServers,
            iceCandidatePoolSize: res.iceCandidatePoolSize || 4,
            bundlePolicy: res.bundlePolicy || 'max-bundle',
            rtcpMuxPolicy: res.rtcpMuxPolicy || 'require',
          };
        }
      } catch (e) {
        // Keep built-in STUN+TURN fallback.
      }
    })();
    await this.iceConfigPromise;
    this.iceConfigPromise = null;
  }

  on(event, callback) {
    this.handlers[event] = callback;
  }

  emit(event, data) {
    if (this.handlers[event]) this.handlers[event](data);
  }

  /**
   * Create peer connection and capture local media.
   * sendSignal(signal) is invoked for every outgoing offer/answer/candidate.
   */
  async setup({ video, sendSignal }) {
    if (this.preparing) {
      await this.preparing;
      this.sendSignal = sendSignal;
    }
    let finished;
    this.preparing = new Promise((resolve) => { finished = resolve; });
    try {
      const w = loadWebRTC();
      if (!w) return false;

      this.sendSignal = sendSignal;
      if (this.pc && this.localStream && this.preparedVideo === !!video) {
        return true;
      }

      this.close();
      this.sendSignal = sendSignal;
      await this.refreshIceServers();

      this.localStream = await w.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: video
          ? { facingMode: 'user', width: 640, height: 480, frameRate: 24 }
          : false,
      });

      this.pc = new w.RTCPeerConnection(ICE_CONFIG);
      this.localStream.getTracks().forEach((track) => {
        this.pc.addTrack(track, this.localStream);
      });

      this.pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const raw = typeof event.candidate.toJSON === 'function'
          ? event.candidate.toJSON()
          : event.candidate;
        const candidate = {
          candidate: raw.candidate,
          sdpMid: raw.sdpMid == null ? null : raw.sdpMid,
          sdpMLineIndex: raw.sdpMLineIndex == null ? null : raw.sdpMLineIndex,
        };
        if (!candidate.candidate) return;
        this.localCandidates.push(candidate);
        this.sendSignal?.({ type: 'candidate', candidate });
      };

      const onRemote = (stream) => {
        this.remoteStream = stream;
        this.emit('remoteStream', stream);
      };
      this.pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) onRemote(event.streams[0]);
        else if (event.track) {
          const stream = this.remoteStream || new w.MediaStream();
          try { stream.addTrack(event.track); } catch (e) {}
          onRemote(stream);
        }
      };
      this.pc.onaddstream = (event) => {
        if (event.stream) onRemote(event.stream);
      };

      this.pc.onconnectionstatechange = () =>
        this.emit('connectionState', this.pc.connectionState);
      this.pc.oniceconnectionstatechange = () => {
        const state = this.pc.iceConnectionState;
        this.emit('iceState', state);
        if (state === 'failed') {
          this.restartIce().catch(() => {});
        }
      };

      if (video) this.startQualityMonitor();
      this.preparedVideo = !!video;

      return true;
    } finally {
      finished();
      this.preparing = null;
    }
  }

  startQualityMonitor() {
    this.stopQualityMonitor();
    this.qualityTimer = setInterval(() => this.checkQuality(), 3000);
  }

  stopQualityMonitor() {
    if (this.qualityTimer) {
      clearInterval(this.qualityTimer);
      this.qualityTimer = null;
    }
    this.lastStats = null;
  }

  async checkQuality() {
    if (!this.pc || !this.pc.getStats) return;
    try {
      const stats = await this.pc.getStats();
      let rtt = null;
      let sent = 0;
      let lost = 0;
      let out = null;

      const handle = (report) => {
        if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
          rtt = report.currentRoundTripTime;
        }
        if (report.type === 'remote-inbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
          lost = report.packetsLost || 0;
          if (report.roundTripTime) rtt = report.roundTripTime;
        }
        if (report.type === 'outbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
          out = { packetsSent: report.packetsSent || 0 };
        }
      };
      if (typeof stats.forEach === 'function') stats.forEach(handle);
      else if (typeof stats.values === 'function') for (const r of stats.values()) handle(r);

      let lossRatio = 0;
      if (out) {
        const prev = this.lastStats;
        if (prev) {
          const dSent = out.packetsSent - prev.packetsSent;
          const dLost = lost - prev.packetsLost;
          lossRatio = dSent > 0 ? Math.max(0, dLost) / dSent : 0;
        }
        this.lastStats = { packetsSent: out.packetsSent, packetsLost: lost };
      }

      const rttMs = (rtt || 0) * 1000;
      const bad = rttMs > 350 || lossRatio > 0.08;
      const good = rttMs > 0 && rttMs < 150 && lossRatio < 0.02;

      if (bad && this.qualityTier < QUALITY_TIERS.length - 1) {
        this.qualityTier += 1;
        this.applyQualityTier();
      } else if (good && this.qualityTier > 0) {
        this.qualityTier -= 1;
        this.applyQualityTier();
      }
    } catch (e) {}
  }

  async applyQualityTier() {
    const tier = QUALITY_TIERS[this.qualityTier];
    try {
      const senders = this.pc.getSenders ? this.pc.getSenders() : [];
      const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
      if (!videoSender || !videoSender.getParameters) return;
      const params = videoSender.getParameters();
      if (!params.encodings || !params.encodings.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = tier.maxBitrate;
      params.encodings[0].maxFramerate = tier.maxFramerate;
      params.encodings[0].scaleResolutionDownBy = tier.scale;
      await videoSender.setParameters(params);
      this.emit('quality', tier.name);
    } catch (e) {
      console.warn('applyQualityTier failed:', e.message);
    }
  }

  async flushPendingCandidates() {
    const w = loadWebRTC();
    const pending = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const c of pending) {
      try {
        await this.pc.addIceCandidate(new w.RTCIceCandidate(c));
      } catch (e) {
        console.warn('addIceCandidate failed:', e.message);
      }
    }
  }

  async makeOffer() {
    if (!this.pc || this.makingOffer) return;
    if (this.pc.localDescription) {
      this.replayOffer();
      return;
    }
    this.makingOffer = true;
    try {
      const offer = await this.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await this.pc.setLocalDescription(offer);
      // Trickle ICE: send the offer immediately. Waiting for gather made
      // both phones sit on Connecting when TURN was needed.
      this.replayOffer();
      // Apply any answer that arrived before our offer was ready.
      if (this.pendingAnswer && this.pc.signalingState === 'have-local-offer') {
        const sdp = this.pendingAnswer;
        this.pendingAnswer = null;
        await this.pc.setRemoteDescription(
          new (loadWebRTC()).RTCSessionDescription({ type: 'answer', sdp })
        );
        this.hasRemoteDescription = true;
        await this.flushPendingCandidates();
      }
    } finally {
      this.makingOffer = false;
    }
  }

  replayOffer() {
    const sdp = this.pc?.localDescription?.sdp;
    if (!sdp || this.hasRemoteDescription || !this.sendSignal) return;
    this.sendSignal({ type: 'offer', sdp });
    this.localCandidates.forEach((candidate) => {
      this.sendSignal({ type: 'candidate', candidate });
    });
  }

  handleSignal(signal) {
    this.signalChain = (this.signalChain || Promise.resolve())
      .then(() => this.applySignal(signal))
      .catch((e) => console.warn('handleSignal error:', e.message));
    return this.signalChain;
  }

  async applySignal(signal) {
    const w = loadWebRTC();
    if (!w || !this.pc || !signal) return;

    if (signal.type === 'offer') {
      if (signal.sdp && signal.sdp === this.lastRemoteSdp) {
        if (this.pc.signalingState === 'stable') {
          const sdp = this.lastAnswerSdp || this.pc.localDescription?.sdp;
          if (sdp) this.sendSignal?.({ type: 'answer', sdp });
          this.localCandidates.forEach((candidate) => {
            this.sendSignal?.({ type: 'candidate', candidate });
          });
        }
        return;
      }
      // Glare: if we also have a local offer, roll back and accept theirs.
      if (this.pc.signalingState === 'have-local-offer') {
        try {
          await this.pc.setLocalDescription({ type: 'rollback' });
        } catch (e) {
          // Older RN WebRTC may not support rollback — ignore and try setRemote.
        }
      }
      this.lastRemoteSdp = signal.sdp;
      await this.pc.setRemoteDescription(
        new w.RTCSessionDescription({ type: 'offer', sdp: signal.sdp })
      );
      this.hasRemoteDescription = true;
      await this.flushPendingCandidates();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      const sdp = this.pc.localDescription?.sdp || answer.sdp;
      this.lastAnswerSdp = sdp;
      this.sendSignal?.({ type: 'answer', sdp });
      this.localCandidates.forEach((candidate) => {
        this.sendSignal?.({ type: 'candidate', candidate });
      });
    } else if (signal.type === 'answer') {
      // Buffer early answers (auto-answer race) until our local offer exists.
      if (this.pc.signalingState !== 'have-local-offer') {
        this.pendingAnswer = signal.sdp;
        return;
      }
      this.pendingAnswer = null;
      await this.pc.setRemoteDescription(
        new w.RTCSessionDescription({ type: 'answer', sdp: signal.sdp })
      );
      this.hasRemoteDescription = true;
      await this.flushPendingCandidates();
    } else if (signal.type === 'candidate' && signal.candidate) {
      if (this.hasRemoteDescription) {
        try {
          await this.pc.addIceCandidate(new w.RTCIceCandidate(signal.candidate));
        } catch (e) {
          console.warn('late addIceCandidate failed:', e.message);
        }
      } else {
        this.pendingCandidates.push(signal.candidate);
      }
    }
  }

  resendOffer() {
    this.replayOffer();
  }

  async restartIce() {
    if (!this.pc || this.iceRestarts >= 3) return;
    this.iceRestarts += 1;
    try {
      this.localCandidates = [];
      if (this.pc.restartIce) this.pc.restartIce();
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      this.hasRemoteDescription = false;
      this.replayOffer();
    } catch (e) {
      console.warn('restartIce failed:', e.message);
    }
  }

  setMicEnabled(enabled) {
    this.localStream?.getAudioTracks().forEach((t) => (t.enabled = enabled));
  }

  setCameraEnabled(enabled) {
    this.localStream?.getVideoTracks().forEach((t) => (t.enabled = enabled));
  }

  setRemoteEnabled(enabled) {
    this.remoteStream?.getTracks().forEach((t) => { t.enabled = enabled; });
  }

  switchCamera() {
    this.localStream?.getVideoTracks().forEach((t) => {
      if (t._switchCamera) t._switchCamera();
    });
  }

  close() {
    this.stopQualityMonitor();
    this.qualityTier = 0;
    try {
      this.localStream?.getTracks().forEach((t) => t.stop());
    } catch (e) {}
    try {
      this.pc?.close();
    } catch (e) {}
    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pendingCandidates = [];
    this.pendingAnswer = null;
    this.localCandidates = [];
    this.hasRemoteDescription = false;
    this.lastRemoteSdp = null;
    this.lastAnswerSdp = null;
    this.sendSignal = null;
    this.signalChain = Promise.resolve();
    this.makingOffer = false;
    this.preparedVideo = null;
    this.iceRestarts = 0;
  }
}

export default new WebRTCService();
export { loadWebRTC };
