require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const socketIo = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');

const pool = require('./shared/db/connection');
// const { formatResponse } = require('./shared/middleware/responseFormatter');
const { apiLimiter } = require('./shared/middleware/rateLimit');
const auditLogger = require('./shared/middleware/auditLogger');
const metricsService = require('./services/core/services/metricsService');

const authRoutes = require('./services/core/routes/auth');
const userRoutes = require('./services/core/routes/users');
const chatRoutes = require('./services/chat/routes/chats');
const groupRoutes = require('./services/groups/routes/groups');
const callRoutes = require('./services/calls/routes/calls');
const mediaRoutes = require('./services/media/routes/media');
const adminRoutes = require('./services/core/routes/admin');
const supportRoutes = require('./services/core/routes/support');
const complianceRoutes = require('./services/core/routes/compliance');
const e2eeRoutes = require('./services/media/routes/e2ee');
const kmsRoutes = require('./services/media/routes/kms');
const metricsRoutes = require('./services/core/routes/metrics');
const searchRoutes = require('./services/core/routes/search');
const channelRoutes = require('./services/groups/routes/channels');
const messageRoutes = require('./services/chat/routes/messages');
const broadcastRoutes = require('./services/chat/routes/broadcast');
const blockingRoutes = require('./services/core/routes/blocking');
const backupRoutes = require('./services/chat/routes/backup');
const pairingRoutes = require('./services/core/routes/pairing');
const statusRoutes = require('./services/groups/routes/status');
const donateRoutes = require('./services/core/routes/donate');
const pushRoutes = require('./services/notify/routes/push');

const { setupSocketHandlers } = require('./socket/socketHandlers');

const app = express();
const server = http.createServer(app);

const allowedOrigins = [...new Set([
  ...(process.env.CLIENT_URL || 'http://localhost:3000,http://localhost:19006,http://127.0.0.1:56922')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  // Web client and admin are served from these hosts.
  'https://api.vymera.app',
  'https://vymera.app',
  'https://www.vymera.app',
])];

const io = socketIo(server, {
  pingInterval: 10000,
  pingTimeout: 5000,
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

global.pool = pool;

app.use(helmet());

// Behind nginx — required for express-rate-limit to read X-Forwarded-For.
app.set('trust proxy', 1);

app.use(cors({
  // Browsers must be on an allowed origin; native mobile clients send
  // no Origin header so they always pass.
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(null, false);
  },
  credentials: true,
}));

app.use('/api', apiLimiter);
// app.use(auditLogger());
// app.use(metricsService.httpRequestMetricsMiddleware);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public'))); // /privacy, /terms etc.

// Client crash/error reports (mobile). No auth — reports arrive in any state.
app.post('/api/log/client-error', express.json({ limit: '256kb' }), (req, res) => {
  try {
    const fs = require('fs');
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      ip: req.ip,
      type: String(req.body?.type || '').slice(0, 40),
      text: String(req.body?.text || '').slice(0, 300),
    }) + String.fromCharCode(10);
    fs.appendFileSync(path.join(__dirname, 'client_errors.log'), line);
    console.error('[CLIENT-ERROR]', (req.body.type || '?'), String(req.body.text || '').slice(0, 300));
  } catch (e) {}
  res.json({ ok: true });
});
app.get(['/privacy', '/terms', '/refund', '/delete-account', '/invite'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', req.path + '.html'));
});
// Public invite links → try opening the Android/iOS app, then fall back to web.
app.get('/c/:username', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'open-invite.html'));
});
app.get('/g/:code', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'open-invite.html'));
});
// WhatsApp Web-style browser client (same UI as the desktop app, minus
// Electron-only features). QR pairing runs through /api/pairing/*.
app.use('/web', express.static(path.join(__dirname, '..', 'apps', 'desktop', 'renderer')));
// app.use(formatResponse);

require('./shared/lib/accountSafety').ensureComplianceSchema().catch((e) => {
  console.warn('Compliance schema setup:', e.message);
});
require('./shared/lib/messageRelay').ensurePrivacySchema().catch((e) => {
  console.warn('Privacy schema setup:', e.message);
});
require('./services/groups/controllers/channelController').ensureOfficialChannel().catch((e) => {
  console.warn('Official channel setup:', e.message);
});

pool.getConnection()
  .then((connection) => {
    console.log('Database Connected');
    connection.release();
  })
  .catch((err) => {
    console.error('Database Connection Error:', err.message);
    console.log('Server will continue running without database connection for testing');
  });

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/compliance', complianceRoutes);
app.use('/api/e2ee', e2eeRoutes);
app.use('/api/kms', kmsRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/channels', channelRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/broadcast', broadcastRoutes);
app.use('/api/blocking', blockingRoutes);
// Full-chat backups would bypass end-to-end encryption — disabled unless
// explicitly enabled on a trusted admin host via ADMIN_BACKUP_ENABLED=true.
if (process.env.ADMIN_BACKUP_ENABLED === 'true') {
  app.use('/api/backup', backupRoutes);
}
app.use('/api/pairing', pairingRoutes);
app.use('/api/status', statusRoutes);
app.use('/api/donate', donateRoutes);
app.use('/api/push', pushRoutes);

app.get('/', (req, res) => {
  res.json({
    name: 'Vymera Backend API',
    version: '1.0.0',
    status: 'running',
    endpoints: {
      health: '/health',
      metrics: '/api/metrics/metrics',
      auth: '/api/auth',
      users: '/api/users',
      chats: '/api/chats',
      groups: '/api/groups',
      calls: '/api/calls',
      media: '/api/media',
      admin: '/api/admin',
      compliance: '/api/compliance',
      e2ee: '/api/e2ee',
      kms: '/api/kms',
      search: '/api/search',
      channels: '/api/channels',
      status: '/api/status',
    },
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Test endpoint to debug OTP issue. Disabled in production.
app.post('/test-otp', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  console.log('=== Test OTP endpoint called ===');
  console.log('Request body:', req.body);
  console.log('Request headers:', req.headers);
  console.log('Request IP:', req.ip);
  console.log('================================');
  res.json({ 
    success: true, 
    message: 'Test endpoint working',
    receivedBody: req.body,
    receivedHeaders: {
      'content-type': req.headers['content-type'],
      'user-agent': req.headers['user-agent']
    },
    timestamp: new Date().toISOString()
  });
});

// Debug endpoint to check server status
app.get('/debug', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  console.log('=== Debug endpoint called ===');
  res.json({
    status: 'running',
    timestamp: new Date().toISOString(),
    env: {
      NODE_ENV: process.env.NODE_ENV,
      PORT: process.env.PORT,
      HOST: process.env.HOST
    },
    database: global.pool ? 'connected' : 'disconnected'
  });
});

app.set('io', io);
setupSocketHandlers(io);

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Not found' });
});

app.use((err, req, res, next) => {
  console.error('Error:', err);
  console.error('Error stack:', err.stack);
  // Send plain text to avoid JSON parsing issues in error handler
  res.status(err.status || 500).send(JSON.stringify({
    success: false,
    message: err.message || 'Internal Server Error',
  }));
});

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
  try {
    const { initFirebase } = require('./services/notify/services/pushService');
    initFirebase();
  } catch (e) {
    console.warn('Firebase push init skipped:', e.message);
  }
  try {
    require('./services/core/services/supportMailSync').startSupportMailSync();
  } catch (e) {
    console.warn('Support mail sync not started:', e.message);
  }
  console.log(`For local testing: http://localhost:${PORT}`);
  console.log(`For emulator: http://10.0.2.2:${PORT}`);
  console.log(`For network testing: http://192.168.1.5:${PORT} (if this is your local IP)`);
});
