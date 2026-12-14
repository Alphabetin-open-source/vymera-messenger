const mysql = require('mysql2/promise');
require('dotenv').config();

async function initDatabase() {
  // First connection without database to create it
  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || 'localhost',
    port: process.env.MYSQL_PORT || 3306,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || ''
  });

  let dbConnection = null;

  try {
    // Create database if not exists
    await connection.execute(`CREATE DATABASE IF NOT EXISTS \`${process.env.MYSQL_DATABASE || 'alphachat'}\``);
    await connection.end();
    
    // Connect with database specified
    dbConnection = await mysql.createConnection({
      host: process.env.MYSQL_HOST || 'localhost',
      port: process.env.MYSQL_PORT || 3306,
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD || '',
      database: process.env.MYSQL_DATABASE || 'alphachat'
    });

    // Create tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(36) PRIMARY KEY,
        alphaId VARCHAR(255) UNIQUE NOT NULL,
        countryCode VARCHAR(10) NOT NULL,
        mobileNumber VARCHAR(20) UNIQUE NOT NULL,
        isMobileVerified BOOLEAN DEFAULT FALSE,
        profilePicture TEXT,
        fullName VARCHAR(255) NOT NULL,
        username VARCHAR(255) UNIQUE NOT NULL,
        bio TEXT,
        statusMessage TEXT,
        email VARCHAR(255) UNIQUE,
        googleId VARCHAR(255) UNIQUE,
        appleId VARCHAR(255) UNIQUE,
        password VARCHAR(255),
        securityPin VARCHAR(255),
        twoFactorEnabled BOOLEAN DEFAULT FALSE,
        twoFactorMethod VARCHAR(50),
        profilePhotoPrivacy VARCHAR(50) DEFAULT 'everyone',
        lastSeenPrivacy VARCHAR(50) DEFAULT 'everyone',
        statusMessagePrivacy VARCHAR(50) DEFAULT 'everyone',
        blockedUsers TEXT,
        isOnline BOOLEAN DEFAULT FALSE,
        lastSeen DATETIME DEFAULT CURRENT_TIMESTAMP,
        isBlocked BOOLEAN DEFAULT FALSE,
        isSuspended BOOLEAN DEFAULT FALSE,
        isAdmin BOOLEAN DEFAULT FALSE,
        otpCode VARCHAR(10),
        otpExpiresAt DATETIME,
        otpAttempts INT DEFAULT 0,
        otpBlockedUntil DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_username (username),
        INDEX idx_mobileNumber (mobileNumber),
        INDEX idx_alphaId (alphaId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS devices (
        id VARCHAR(36) PRIMARY KEY,
        deviceId VARCHAR(255) NOT NULL,
        deviceName VARCHAR(255) NOT NULL,
        platform VARCHAR(50) NOT NULL,
        deviceModel VARCHAR(255),
        osVersion VARCHAR(50),
        appVersion VARCHAR(50),
        lastActive DATETIME DEFAULT CURRENT_TIMESTAMP,
        isActive BOOLEAN DEFAULT TRUE,
        pushToken TEXT,
        userId VARCHAR(36) NOT NULL,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_deviceId (deviceId),
        INDEX idx_userId (userId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS chats (
        id VARCHAR(36) PRIMARY KEY,
        unreadCount TEXT,
        lastMessageAt DATETIME,
        isPinned BOOLEAN DEFAULT FALSE,
        isArchived BOOLEAN DEFAULT FALSE,
        isMuted BOOLEAN DEFAULT FALSE,
        mutedUntil DATETIME,
        memberPrefs TEXT,
        senderId VARCHAR(36) NOT NULL,
        receiverId VARCHAR(36) NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (senderId) REFERENCES users(id),
        FOREIGN KEY (receiverId) REFERENCES users(id),
        UNIQUE KEY unique_chat (senderId, receiverId),
        INDEX idx_senderId (senderId),
        INDEX idx_receiverId (receiverId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS messages (
        id VARCHAR(36) PRIMARY KEY,
        chatId VARCHAR(36) NOT NULL,
        senderId VARCHAR(36) NOT NULL,
        content TEXT NOT NULL,
        messageType VARCHAR(50) DEFAULT 'text',
        mediaUrl TEXT,
        mediaMetadata TEXT,
        duration INT,
        status VARCHAR(50) DEFAULT 'sent',
        isEdited BOOLEAN DEFAULT FALSE,
        editedAt DATETIME,
        isDeleted BOOLEAN DEFAULT FALSE,
        replyTo VARCHAR(36),
        reactions TEXT,
        isStarred BOOLEAN DEFAULT FALSE,
        forwardedFrom VARCHAR(36),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (chatId) REFERENCES chats(id) ON DELETE CASCADE,
        FOREIGN KEY (senderId) REFERENCES users(id),
        INDEX idx_chatId (chatId),
        INDEX idx_senderId (senderId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS \`groups\` (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        groupPicture TEXT,
        ownerId VARCHAR(36) NOT NULL,
        admins TEXT,
        members TEXT,
        permissions TEXT,
        lastMessageAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (ownerId) REFERENCES users(id),
        INDEX idx_ownerId (ownerId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS group_messages (
        id VARCHAR(36) PRIMARY KEY,
        groupId VARCHAR(36) NOT NULL,
        senderId VARCHAR(36) NOT NULL,
        content TEXT NOT NULL,
        messageType VARCHAR(50) DEFAULT 'text',
        mediaUrl TEXT,
        mediaMetadata TEXT,
        duration INT,
        isEdited BOOLEAN DEFAULT FALSE,
        editedAt DATETIME,
        isDeleted BOOLEAN DEFAULT FALSE,
        isPinned BOOLEAN DEFAULT FALSE,
        mentions TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (groupId) REFERENCES \`groups\`(id) ON DELETE CASCADE,
        FOREIGN KEY (senderId) REFERENCES users(id),
        INDEX idx_groupId (groupId),
        INDEX idx_senderId (senderId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS calls (
        id VARCHAR(36) PRIMARY KEY,
        callerId VARCHAR(36) NOT NULL,
        receiverId VARCHAR(36) NOT NULL,
        groupId VARCHAR(36),
        callType VARCHAR(50) NOT NULL,
        callMode VARCHAR(50) DEFAULT 'one-to-one',
        status VARCHAR(50) DEFAULT 'initiated',
        duration INT DEFAULT 0,
        startedAt DATETIME,
        endedAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (callerId) REFERENCES users(id),
        FOREIGN KEY (receiverId) REFERENCES users(id),
        INDEX idx_callerId (callerId),
        INDEX idx_receiverId (receiverId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS security_logs (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        action VARCHAR(255) NOT NULL,
        details TEXT,
        ipAddress VARCHAR(50),
        userAgent TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_userId (userId),
        INDEX idx_createdAt (createdAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // E2EE Key Management Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS user_keys (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        keyType VARCHAR(50) NOT NULL,
        keyId VARCHAR(255) NOT NULL,
        publicKey TEXT NOT NULL,
        privateKey TEXT,
        signature TEXT,
        deviceId VARCHAR(36),
        isActive BOOLEAN DEFAULT TRUE,
        keyVersion INT DEFAULT 1,
        expiresAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (deviceId) REFERENCES devices(id) ON DELETE SET NULL,
        UNIQUE KEY unique_user_key (userId, keyType, keyId),
        INDEX idx_userId (userId),
        INDEX idx_keyType (keyType)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS message_encryption_keys (
        id VARCHAR(36) PRIMARY KEY,
        messageId VARCHAR(36) NOT NULL,
        senderKeyId VARCHAR(36) NOT NULL,
        receiverKeyId VARCHAR(36) NOT NULL,
        sessionKey TEXT NOT NULL,
        keyVersion INT DEFAULT 1,
        expiresAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (messageId) REFERENCES messages(id) ON DELETE CASCADE,
        FOREIGN KEY (senderKeyId) REFERENCES user_keys(id) ON DELETE CASCADE,
        FOREIGN KEY (receiverKeyId) REFERENCES user_keys(id) ON DELETE CASCADE,
        UNIQUE KEY unique_message_key (messageId),
        INDEX idx_messageId (messageId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Session Management Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        sessionId VARCHAR(255) NOT NULL,
        deviceFingerprint TEXT,
        ipAddress VARCHAR(50),
        userAgent TEXT,
        location TEXT,
        isActive BOOLEAN DEFAULT TRUE,
        lastActivity DATETIME DEFAULT CURRENT_TIMESTAMP,
        expiresAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_session (sessionId),
        INDEX idx_userId (userId),
        INDEX idx_sessionId (sessionId),
        INDEX idx_expiresAt (expiresAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS user_tokens (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        tokenType VARCHAR(50) NOT NULL,
        token TEXT NOT NULL,
        scope TEXT,
        expiresAt DATETIME,
        isRevoked BOOLEAN DEFAULT FALSE,
        revokedAt DATETIME,
        deviceId VARCHAR(36),
        metadata TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (deviceId) REFERENCES devices(id) ON DELETE SET NULL,
        INDEX idx_userId (userId),
        INDEX idx_tokenType (tokenType),
        INDEX idx_expiresAt (expiresAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // RBAC Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS user_roles (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        permissions TEXT,
        isSystemRole BOOLEAN DEFAULT FALSE,
        isDefault BOOLEAN DEFAULT FALSE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY unique_role_name (name),
        INDEX idx_name (name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS user_role_assignments (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        roleId VARCHAR(36) NOT NULL,
        assignedBy VARCHAR(36),
        assignedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        expiresAt DATETIME,
        isActive BOOLEAN DEFAULT TRUE,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (roleId) REFERENCES user_roles(id) ON DELETE CASCADE,
        FOREIGN KEY (assignedBy) REFERENCES users(id) ON DELETE SET NULL,
        UNIQUE KEY unique_user_role (userId, roleId),
        INDEX idx_userId (userId),
        INDEX idx_roleId (roleId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS user_permissions (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36),
        roleId VARCHAR(36),
        resource VARCHAR(100) NOT NULL,
        action VARCHAR(100) NOT NULL,
        conditions TEXT,
        isGranted BOOLEAN DEFAULT TRUE,
        grantedBy VARCHAR(36),
        grantedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        expiresAt DATETIME,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (roleId) REFERENCES user_roles(id) ON DELETE CASCADE,
        FOREIGN KEY (grantedBy) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_userId (userId),
        INDEX idx_roleId (roleId),
        INDEX idx_resource (resource),
        INDEX idx_action (action)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Messaging Feature Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS message_receipts (
        id VARCHAR(36) PRIMARY KEY,
        messageId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        receiptType VARCHAR(50) NOT NULL,
        receivedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (messageId) REFERENCES messages(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_message_receipt (messageId, userId, receiptType),
        INDEX idx_messageId (messageId),
        INDEX idx_userId (userId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS message_reactions (
        id VARCHAR(36) PRIMARY KEY,
        messageId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        reaction VARCHAR(50) NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (messageId) REFERENCES messages(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_message_reaction (messageId, userId, reaction),
        INDEX idx_messageId (messageId),
        INDEX idx_userId (userId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS message_mentions (
        id VARCHAR(36) PRIMARY KEY,
        messageId VARCHAR(36) NOT NULL,
        mentionedUserId VARCHAR(36) NOT NULL,
        mentionedBy VARCHAR(36) NOT NULL,
        isRead BOOLEAN DEFAULT FALSE,
        readAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (messageId) REFERENCES messages(id) ON DELETE CASCADE,
        FOREIGN KEY (mentionedUserId) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (mentionedBy) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_message_mention (messageId, mentionedUserId),
        INDEX idx_messageId (messageId),
        INDEX idx_mentionedUserId (mentionedUserId),
        INDEX idx_mentionedBy (mentionedBy)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Group Feature Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS group_roles (
        id VARCHAR(36) PRIMARY KEY,
        groupId VARCHAR(36) NOT NULL,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        permissions TEXT,
        isDefault BOOLEAN DEFAULT FALSE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (groupId) REFERENCES \`groups\`(id) ON DELETE CASCADE,
        UNIQUE KEY unique_group_role (groupId, name),
        INDEX idx_groupId (groupId),
        INDEX idx_name (name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS group_role_assignments (
        id VARCHAR(36) PRIMARY KEY,
        groupId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        roleId VARCHAR(36) NOT NULL,
        assignedBy VARCHAR(36),
        assignedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        expiresAt DATETIME,
        isActive BOOLEAN DEFAULT TRUE,
        FOREIGN KEY (groupId) REFERENCES \`groups\`(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (roleId) REFERENCES group_roles(id) ON DELETE CASCADE,
        FOREIGN KEY (assignedBy) REFERENCES users(id) ON DELETE SET NULL,
        UNIQUE KEY unique_group_user_role (groupId, userId, roleId),
        INDEX idx_groupId (groupId),
        INDEX idx_userId (userId),
        INDEX idx_roleId (roleId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS group_permissions (
        id VARCHAR(36) PRIMARY KEY,
        groupId VARCHAR(36),
        roleId VARCHAR(36),
        userId VARCHAR(36),
        resource VARCHAR(100) NOT NULL,
        action VARCHAR(100) NOT NULL,
        conditions TEXT,
        isGranted BOOLEAN DEFAULT TRUE,
        grantedBy VARCHAR(36),
        grantedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        expiresAt DATETIME,
        FOREIGN KEY (groupId) REFERENCES \`groups\`(id) ON DELETE CASCADE,
        FOREIGN KEY (roleId) REFERENCES group_roles(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (grantedBy) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_groupId (groupId),
        INDEX idx_roleId (roleId),
        INDEX idx_userId (userId),
        INDEX idx_resource (resource),
        INDEX idx_action (action)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Channel Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS channels (
        id VARCHAR(36) PRIMARY KEY,
        ownerId VARCHAR(36) NOT NULL,
        name VARCHAR(255) NOT NULL,
        username VARCHAR(255) UNIQUE,
        description TEXT,
        avatar TEXT,
        coverImage TEXT,
        category VARCHAR(100),
        tags TEXT,
        isPublic BOOLEAN DEFAULT TRUE,
        isVerified BOOLEAN DEFAULT FALSE,
        isOfficial BOOLEAN DEFAULT FALSE,
        subscriberCount INT DEFAULT 0,
        viewCount INT DEFAULT 0,
        postCount INT DEFAULT 0,
        language VARCHAR(10),
        country VARCHAR(10),
        settings TEXT,
        monetizationEnabled BOOLEAN DEFAULT FALSE,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (ownerId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_ownerId (ownerId),
        INDEX idx_username (username),
        INDEX idx_category (category),
        INDEX idx_isPublic (isPublic)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS channel_subscribers (
        id VARCHAR(36) PRIMARY KEY,
        channelId VARCHAR(36) NOT NULL,
        userId VARCHAR(36) NOT NULL,
        subscribedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        isMuted BOOLEAN DEFAULT FALSE,
        notificationEnabled BOOLEAN DEFAULT TRUE,
        FOREIGN KEY (channelId) REFERENCES channels(id) ON DELETE CASCADE,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_channel_subscriber (channelId, userId),
        INDEX idx_channelId (channelId),
        INDEX idx_userId (userId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS channel_posts (
        id VARCHAR(36) PRIMARY KEY,
        channelId VARCHAR(36) NOT NULL,
        authorId VARCHAR(36) NOT NULL,
        content TEXT NOT NULL,
        mediaUrls TEXT,
        mediaMetadata TEXT,
        postType VARCHAR(50) DEFAULT 'text',
        isPinned BOOLEAN DEFAULT FALSE,
        isScheduled BOOLEAN DEFAULT FALSE,
        scheduledFor DATETIME,
        publishedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        viewCount INT DEFAULT 0,
        likeCount INT DEFAULT 0,
        commentCount INT DEFAULT 0,
        shareCount INT DEFAULT 0,
        FOREIGN KEY (channelId) REFERENCES channels(id) ON DELETE CASCADE,
        FOREIGN KEY (authorId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_channelId (channelId),
        INDEX idx_authorId (authorId),
        INDEX idx_publishedAt (publishedAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Business Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS businesses (
        id VARCHAR(36) PRIMARY KEY,
        ownerId VARCHAR(36) NOT NULL,
        businessName VARCHAR(255) NOT NULL,
        businessType VARCHAR(100),
        description TEXT,
        logo TEXT,
        coverImage TEXT,
        category VARCHAR(100),
        industry VARCHAR(100),
        website VARCHAR(255),
        email VARCHAR(255),
        phone VARCHAR(50),
        address TEXT,
        city VARCHAR(100),
        state VARCHAR(100),
        country VARCHAR(100),
        postalCode VARCHAR(20),
        taxId VARCHAR(50),
        registrationNumber VARCHAR(100),
        isVerified BOOLEAN DEFAULT FALSE,
        verificationStatus VARCHAR(50) DEFAULT 'pending',
        verificationDocuments TEXT,
        businessHours TEXT,
        timezone VARCHAR(50),
        settings TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (ownerId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_ownerId (ownerId),
        INDEX idx_businessName (businessName),
        INDEX idx_category (category),
        INDEX idx_isVerified (isVerified)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS business_catalogs (
        id VARCHAR(36) PRIMARY KEY,
        businessId VARCHAR(36) NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        isActive BOOLEAN DEFAULT TRUE,
        sortOrder INT DEFAULT 0,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (businessId) REFERENCES businesses(id) ON DELETE CASCADE,
        INDEX idx_businessId (businessId),
        INDEX idx_sortOrder (sortOrder)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS business_products (
        id VARCHAR(36) PRIMARY KEY,
        businessId VARCHAR(36) NOT NULL,
        catalogId VARCHAR(36),
        name VARCHAR(255) NOT NULL,
        description TEXT,
        sku VARCHAR(100),
        barcode VARCHAR(100),
        price DECIMAL(10, 2),
        comparePrice DECIMAL(10, 2),
        costPrice DECIMAL(10, 2),
        currency VARCHAR(10) DEFAULT 'USD',
        images TEXT,
        videos TEXT,
        attributes TEXT,
        variants TEXT,
        inventory INT DEFAULT 0,
        lowStockThreshold INT DEFAULT 10,
        weight DECIMAL(10, 2),
        weightUnit VARCHAR(20),
        dimensions TEXT,
        isActive BOOLEAN DEFAULT TRUE,
        isFeatured BOOLEAN DEFAULT FALSE,
        sortOrder INT DEFAULT 0,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (businessId) REFERENCES businesses(id) ON DELETE CASCADE,
        FOREIGN KEY (catalogId) REFERENCES business_catalogs(id) ON DELETE SET NULL,
        INDEX idx_businessId (businessId),
        INDEX idx_catalogId (catalogId),
        INDEX idx_sku (sku),
        INDEX idx_isActive (isActive)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // API Platform Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS api_keys (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        name VARCHAR(255) NOT NULL,
        keyPrefix VARCHAR(20) NOT NULL,
        apiKeyHash TEXT NOT NULL,
        scopes TEXT,
        rateLimit INT DEFAULT 1000,
        rateLimitPeriod VARCHAR(20) DEFAULT 'hour',
        ipAddressWhitelist TEXT,
        isActive BOOLEAN DEFAULT TRUE,
        expiresAt DATETIME,
        lastUsedAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_key_prefix (keyPrefix),
        INDEX idx_userId (userId),
        INDEX idx_keyPrefix (keyPrefix),
        INDEX idx_isActive (isActive)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS api_usage (
        id VARCHAR(36) PRIMARY KEY,
        apiKeyId VARCHAR(36) NOT NULL,
        endpoint VARCHAR(255) NOT NULL,
        method VARCHAR(10) NOT NULL,
        statusCode INT,
        responseTime INT,
        requestSize INT,
        responseSize INT,
        ipAddress VARCHAR(50),
        userAgent TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (apiKeyId) REFERENCES api_keys(id) ON DELETE CASCADE,
        INDEX idx_apiKeyId (apiKeyId),
        INDEX idx_timestamp (timestamp),
        INDEX idx_endpoint (endpoint)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS api_webhooks (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        name VARCHAR(255) NOT NULL,
        url TEXT NOT NULL,
        events TEXT NOT NULL,
        secret TEXT,
        isActive BOOLEAN DEFAULT TRUE,
        retryCount INT DEFAULT 3,
        timeout INT DEFAULT 30,
        headers TEXT,
        lastTriggeredAt DATETIME,
        lastSuccessAt DATETIME,
        lastFailureAt DATETIME,
        failureCount INT DEFAULT 0,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_userId (userId),
        INDEX idx_isActive (isActive)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // White Label Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS tenants (
        id VARCHAR(36) PRIMARY KEY,
        ownerId VARCHAR(36) NOT NULL,
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(255) UNIQUE NOT NULL,
        description TEXT,
        plan VARCHAR(50) DEFAULT 'basic',
        status VARCHAR(50) DEFAULT 'active',
        maxUsers INT DEFAULT 100,
        maxStorageGB INT DEFAULT 10,
        maxApisPerDay INT DEFAULT 10000,
        customDomainEnabled BOOLEAN DEFAULT FALSE,
        customBrandingEnabled BOOLEAN DEFAULT FALSE,
        dedicatedDatabaseEnabled BOOLEAN DEFAULT FALSE,
        dedicatedInfrastructureEnabled BOOLEAN DEFAULT FALSE,
        trialEndsAt DATETIME,
        subscriptionEndsAt DATETIME,
        settings TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (ownerId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_ownerId (ownerId),
        INDEX idx_slug (slug),
        INDEX idx_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS tenant_configurations (
        id VARCHAR(36) PRIMARY KEY,
        tenantId VARCHAR(36) NOT NULL,
        configKey VARCHAR(255) NOT NULL,
        configValue TEXT,
        configType VARCHAR(50) DEFAULT 'string',
        isEncrypted BOOLEAN DEFAULT FALSE,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (tenantId) REFERENCES tenants(id) ON DELETE CASCADE,
        UNIQUE KEY unique_tenant_config (tenantId, configKey),
        INDEX idx_tenantId (tenantId),
        INDEX idx_configKey (configKey)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS tenant_branding (
        id VARCHAR(36) PRIMARY KEY,
        tenantId VARCHAR(36) NOT NULL,
        logo TEXT,
        favicon TEXT,
        primaryColor VARCHAR(20),
        secondaryColor VARCHAR(20),
        accentColor VARCHAR(20),
        backgroundColor VARCHAR(20),
        textColor VARCHAR(20),
        font VARCHAR(100),
        customCSS TEXT,
        customJS TEXT,
        loginLogo TEXT,
        loginBackground TEXT,
        emailLogo TEXT,
        emailHeaderColor VARCHAR(20),
        emailFooterText TEXT,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (tenantId) REFERENCES tenants(id) ON DELETE CASCADE,
        UNIQUE KEY unique_tenant_branding (tenantId),
        INDEX idx_tenantId (tenantId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Compliance Tables
    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS consent_records (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36) NOT NULL,
        consentType VARCHAR(100) NOT NULL,
        consentVersion VARCHAR(50) NOT NULL,
        isConsented BOOLEAN NOT NULL,
        consentedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        ipAddress VARCHAR(50),
        userAgent TEXT,
        metadata TEXT,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY unique_user_consent (userId, consentType, consentVersion),
        INDEX idx_userId (userId),
        INDEX idx_consentType (consentType),
        INDEX idx_consentedAt (consentedAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS data_retention_policies (
        id VARCHAR(36) PRIMARY KEY,
        policyName VARCHAR(255) NOT NULL,
        dataType VARCHAR(100) NOT NULL,
        retentionPeriod INT NOT NULL,
        retentionUnit VARCHAR(20) DEFAULT 'days',
        actionAfterRetention VARCHAR(50) DEFAULT 'delete',
        isGlobal BOOLEAN DEFAULT TRUE,
        isActive BOOLEAN DEFAULT TRUE,
        description TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_dataType (dataType),
        INDEX idx_isActive (isActive)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await dbConnection.execute(`
      CREATE TABLE IF NOT EXISTS comprehensive_audit_logs (
        id VARCHAR(36) PRIMARY KEY,
        userId VARCHAR(36),
        action VARCHAR(255) NOT NULL,
        resourceType VARCHAR(100),
        resourceId VARCHAR(36),
        details TEXT,
        ipAddress VARCHAR(50),
        userAgent TEXT,
        location TEXT,
        severity VARCHAR(20) DEFAULT 'info',
        category VARCHAR(100),
        tags TEXT,
        metadata TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE SET NULL,
        INDEX idx_userId (userId),
        INDEX idx_action (action),
        INDEX idx_resourceType (resourceType),
        INDEX idx_timestamp (timestamp),
        INDEX idx_severity (severity),
        INDEX idx_category (category)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    console.log('Database initialized successfully!');
  } catch (error) {
    console.error('Error initializing database:', error);
    throw error;
  } finally {
    if (dbConnection) await dbConnection.end();
    if (connection && !connection.connection._closing) await connection.end();
  }
}

initDatabase().catch(console.error);
