/**
 * ICE servers for WebRTC. STUN alone fails on many mobile NATs —
 * include free public TURN so voice/video can connect reliably.
 */
const publicTurn = [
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
];

const buildIceServers = () => {
  const stun = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];

  const custom = [];
  const turnUrl = process.env.TURN_SERVER_URL || process.env.TURN_URL;
  const turnUser = process.env.TURN_SERVER_USERNAME || process.env.TURN_USERNAME;
  const turnPass = process.env.TURN_SERVER_CREDENTIAL || process.env.TURN_PASSWORD;
  if (turnUrl && turnUser && turnPass) {
    custom.push({
      urls: turnUrl.includes(',') ? turnUrl.split(',').map((s) => s.trim()) : turnUrl,
      username: turnUser,
      credential: turnPass,
    });
  }

  return {
    iceServers: [...stun, ...custom, ...publicTurn],
    iceCandidatePoolSize: 4,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  };
};

module.exports = { buildIceServers };
