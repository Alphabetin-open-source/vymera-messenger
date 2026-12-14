-- Vymera Database Schema
-- MySQL Database Setup

CREATE DATABASE IF NOT EXISTS vymera;
USE vymera;

-- Users Table
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  fullName VARCHAR(100) NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  phone VARCHAR(20),
  countryCode VARCHAR(10),
  profilePicture TEXT,
  statusMessage TEXT DEFAULT 'Hey there! I am using Vymera',
  bio TEXT,
  isOnline BOOLEAN DEFAULT FALSE,
  isBlocked BOOLEAN DEFAULT FALSE,
  isSuspended BOOLEAN DEFAULT FALSE,
  isAdmin BOOLEAN DEFAULT FALSE,
  twoFactorEnabled BOOLEAN DEFAULT FALSE,
  twoFactorSecret VARCHAR(255),
  securityPin VARCHAR(10),
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_username (username),
  INDEX idx_email (email),
  INDEX idx_isOnline (isOnline)
);

-- Messages Table
CREATE TABLE IF NOT EXISTS messages (
  id VARCHAR(36) PRIMARY KEY,
  senderId VARCHAR(36) NOT NULL,
  receiverId VARCHAR(36) NOT NULL,

  content TEXT NOT NULL,
  type ENUM('text', 'image', 'video', 'audio', 'voice', 'file', 'location', 'contact') DEFAULT 'text',
  status ENUM('sent', 'delivered', 'read', 'failed') DEFAULT 'sent',
  
  replyTo VARCHAR(36),
  forwardedFrom VARCHAR(36),
  disappearAfter INT,
  disappearAt DATETIME,
  
  encrypted BOOLEAN DEFAULT TRUE,
  reactions JSON,
  mediaMetadata JSON,
  
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  FOREIGN KEY (senderId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (receiverId) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_senderId (senderId),
  INDEX idx_receiverId (receiverId),
  INDEX idx_status (status),
  INDEX idx_encrypted (encrypted),
  INDEX idx_createdAt (createdAt)
);

-- Groups Table
CREATE TABLE IF NOT EXISTS groups (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  ownerId VARCHAR(36) NOT NULL,
  admins JSON,
  members JSON,
  permissions JSON,
  isPrivate BOOLEAN DEFAULT TRUE,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  FOREIGN KEY (ownerId) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_ownerId (ownerId)
);

-- Group Messages Table
CREATE TABLE IF NOT EXISTS group_messages (
  id VARCHAR(36) PRIMARY KEY,
  groupId VARCHAR(36) NOT NULL,
  senderId VARCHAR(36) NOT NULL,
  content TEXT NOT NULL,
  type ENUM('text', 'image', 'video', 'audio', 'voice', 'file', 'location', 'contact') DEFAULT 'text',
  encrypted BOOLEAN DEFAULT TRUE,
  reactions JSON,
  mediaMetadata JSON,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (groupId) REFERENCES groups(id) ON DELETE CASCADE,
  FOREIGN KEY (senderId) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_groupId (groupId),
  INDEX idx_senderId (senderId)
);

-- Calls Table
CREATE TABLE IF NOT EXISTS calls (
  id VARCHAR(36) PRIMARY KEY,
  callerId VARCHAR(36) NOT NULL,
  receiverId VARCHAR(36) NOT NULL,
  groupId VARCHAR(36),
  
  type ENUM('voice', 'video') NOT NULL,
  callMode ENUM('one-to-one', 'group') DEFAULT 'one-to-one',
  status ENUM('initiated', 'ringing', 'connected', 'ended', 'rejected', 'missed', 'failed') DEFAULT 'initiated',
  
  duration INT DEFAULT 0,
  startTime DATETIME,
  endTime DATETIME,
  
  encrypted BOOLEAN DEFAULT TRUE,
  recorded BOOLEAN DEFAULT FALSE,
  recordingUrl TEXT,
  quality ENUM('SD', 'HD', '4K'),
  
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (callerId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (receiverId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (groupId) REFERENCES groups(id) ON DELETE SET NULL,
  INDEX idx_callerId (callerId),
  INDEX idx_receiverId (receiverId),
  INDEX idx_status (status),
  INDEX idx_createdAt (createdAt)
);

-- Blocked Users Table
CREATE TABLE IF NOT EXISTS blocked_users (
  id VARCHAR(36) PRIMARY KEY,
  blockerId VARCHAR(36) NOT NULL,
  blockedId VARCHAR(36) NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (blockerId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (blockedId) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY unique_block (blockerId, blockedId),
  INDEX idx_blockerId (blockerId),
  INDEX idx_blockedId (blockedId)
);

-- User Reports Table
CREATE TABLE IF NOT EXISTS user_reports (
  id VARCHAR(36) PRIMARY KEY,
  reporterId VARCHAR(36) NOT NULL,
  reportedId VARCHAR(36) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  description TEXT,
  status ENUM('pending', 'reviewed', 'resolved', 'dismissed') DEFAULT 'pending',
  action VARCHAR(100),
  notes TEXT,
  reviewedAt DATETIME,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (reporterId) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reportedId) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_reportedId (reportedId),
  INDEX idx_status (status),
  INDEX idx_createdAt (createdAt)
);

-- Broadcast Lists Table
CREATE TABLE IF NOT EXISTS broadcast_lists (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  recipientIds JSON,
  createdBy VARCHAR(36) NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_createdBy (createdBy)
);

-- Backups Table
CREATE TABLE IF NOT EXISTS backups (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  type ENUM('full', 'users', 'messages', 'groups', 'calls') DEFAULT 'full',
  size BIGINT,
  createdBy VARCHAR(36) NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_createdBy (createdBy),
  INDEX idx_createdAt (createdAt)
);

-- Backup Schedules Table
CREATE TABLE IF NOT EXISTS backup_schedules (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  schedule ENUM('daily', 'weekly', 'monthly') NOT NULL,
  type ENUM('full', 'users', 'messages', 'groups', 'calls') DEFAULT 'full',
  createdBy VARCHAR(36) NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_createdBy (createdBy)
);

-- Message Reactions Table
CREATE TABLE IF NOT EXISTS message_reactions (
  id VARCHAR(36) PRIMARY KEY,
  messageId VARCHAR(36) NOT NULL,
  userId VARCHAR(36) NOT NULL,
  emoji VARCHAR(50) NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (messageId) REFERENCES messages(id) ON DELETE CASCADE,
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_messageId (messageId),
  INDEX idx_userId (userId),
  UNIQUE KEY unique_reaction (messageId, userId, emoji)
);

-- Security Logs Table
CREATE TABLE IF NOT EXISTS security_logs (
  id VARCHAR(36) PRIMARY KEY,
  userId VARCHAR(36),
  action VARCHAR(100) NOT NULL,
  details JSON,
  severity ENUM('info', 'success', 'warning', 'danger') DEFAULT 'info',
  ipAddress VARCHAR(50),
  userAgent TEXT,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  
  FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_userId (userId),
  INDEX idx_action (action),
  INDEX idx_severity (severity),
  INDEX idx_createdAt (createdAt)
);

-- Admin accounts are created directly in the database. Do not ship a shared password.
