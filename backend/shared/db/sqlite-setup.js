const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, '..', '..', 'vymera.db');
const db = new sqlite3.Database(dbPath);

const schema = `
-- Users Table
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  fullName TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  phone TEXT,
  countryCode TEXT,
  profilePicture TEXT,
  statusMessage TEXT DEFAULT 'Hey there! I am using Vymera',
  bio TEXT,
  isOnline INTEGER DEFAULT 0,
  isBlocked INTEGER DEFAULT 0,
  isSuspended INTEGER DEFAULT 0,
  isAdmin INTEGER DEFAULT 0,
  twoFactorEnabled INTEGER DEFAULT 0,
  twoFactorSecret TEXT,
  securityPin TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Messages Table
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  senderId TEXT NOT NULL,
  receiverId TEXT NOT NULL,
  content TEXT NOT NULL,
  type TEXT DEFAULT 'text',
  status TEXT DEFAULT 'sent',
  replyTo TEXT,
  forwardedFrom TEXT,
  disappearAfter INTEGER,
  disappearAt DATETIME,
  encrypted INTEGER DEFAULT 1,
  reactions TEXT,
  mediaMetadata TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (senderId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (receiverId) REFERENCES users(id) ON DELETE CASCADE
);

-- Groups Table
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  ownerId TEXT NOT NULL,
  admins TEXT,
  members TEXT,
  permissions TEXT,
  isPrivate INTEGER DEFAULT 1,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ownerId) REFERENCES users(id) ON DELETE CASCADE
);

-- Group Messages Table
CREATE TABLE IF NOT EXISTS group_messages (
  id TEXT PRIMARY KEY,
  groupId TEXT NOT NULL,
  senderId TEXT NOT NULL,
  content TEXT NOT NULL,
  type TEXT DEFAULT 'text',
  encrypted INTEGER DEFAULT 1,
  reactions TEXT,
  mediaMetadata TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (groupId) REFERENCES groups(id) ON DELETE CASCADE,
  FOREIGN KEY (senderId) REFERENCES users(id) ON DELETE CASCADE
);

-- Calls Table
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  callerId TEXT NOT NULL,
  receiverId TEXT NOT NULL,
  groupId TEXT,
  type TEXT NOT NULL,
  callMode TEXT DEFAULT 'one-to-one',
  status TEXT DEFAULT 'initiated',
  duration INTEGER DEFAULT 0,
  startTime DATETIME,
  endTime DATETIME,
  encrypted INTEGER DEFAULT 1,
  recorded INTEGER DEFAULT 0,
  recordingUrl TEXT,
  quality TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (callerId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (receiverId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (groupId) REFERENCES groups(id) ON DELETE SET NULL
);

-- Blocked Users Table
CREATE TABLE IF NOT EXISTS blocked_users (
  id TEXT PRIMARY KEY,
  blockerId TEXT NOT NULL,
  blockedId TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (blockerId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (blockedId) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(blockerId, blockedId)
);

-- User Reports Table
CREATE TABLE IF NOT EXISTS user_reports (
  id TEXT PRIMARY KEY,
  reporterId TEXT NOT NULL,
  reportedId TEXT NOT NULL,
  reason TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'pending',
  action TEXT,
  notes TEXT,
  reviewedAt DATETIME,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (reporterId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reportedId) REFERENCES users(id) ON DELETE CASCADE
);

-- Broadcast Lists Table
CREATE TABLE IF NOT EXISTS broadcast_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  recipientIds TEXT,
  createdBy TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE CASCADE
);

-- Backups Table
CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  filename TEXT NOT NULL,
  type TEXT DEFAULT 'full',
  size INTEGER,
  createdBy TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE CASCADE
);

-- Backup Schedules Table
CREATE TABLE IF NOT EXISTS backup_schedules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  schedule TEXT NOT NULL,
  type TEXT DEFAULT 'full',
  createdBy TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE CASCADE
);

-- Message Reactions Table
CREATE TABLE IF NOT EXISTS message_reactions (
  id TEXT PRIMARY KEY,
  messageId TEXT NOT NULL,
  userId TEXT NOT NULL,
  emoji TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (messageId) REFERENCES messages(id) ON DELETE CASCADE,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(messageId, userId, emoji)
);

-- Security Logs Table
CREATE TABLE IF NOT EXISTS security_logs (
  id TEXT PRIMARY KEY,
  userId TEXT,
  action TEXT NOT NULL,
  details TEXT,
  severity TEXT DEFAULT 'info',
  ipAddress TEXT,
  userAgent TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL
);
`;

db.serialize(() => {
  db.exec(schema, (err) => {
    if (err) {
      console.error('Error creating tables:', err);
      process.exit(1);
    }
    console.log('SQLite database created successfully at:', dbPath);
    
    // Insert default admin user — password comes from ADMIN_DEFAULT_PASSWORD
    // env var, or a random one-time password is generated and printed once.
    const bcrypt = require('bcrypt');
    const crypto = require('crypto');
    const adminId = 'admin-001';
    const password = process.env.ADMIN_DEFAULT_PASSWORD || crypto.randomBytes(12).toString('base64url');
    
    bcrypt.hash(password, 10, (err, hash) => {
      if (err) {
        console.error('Error hashing password:', err);
        process.exit(1);
      }
      
      db.run(
        'INSERT OR IGNORE INTO users (id, username, fullName, email, password, isAdmin) VALUES (?, ?, ?, ?, ?, ?)',
        [adminId, 'admin', 'Vymera Admin', 'admin@vymera.com', hash, 1],
        (err) => {
          if (err) {
            console.error('Error inserting admin user:', err);
          } else {
            console.log('Admin user created successfully');
            if (!process.env.ADMIN_DEFAULT_PASSWORD) {
              console.log('Generated one-time admin password:', password);
              console.log('Save it now — it will not be shown again.');
            }
          }
          db.close();
          process.exit(0);
        }
      );
    });
  });
});
