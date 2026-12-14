/**
 * SQLite migration: creates missing tables and columns in vymera.db
 * so that all backend controllers/routes work correctly.
 * Safe to re-run — uses IF NOT EXISTS and checks existing columns.
 */
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, '..', '..', 'vymera.db'));

const run = (sql) =>
  new Promise((resolve, reject) =>
    db.run(sql, (err) => (err ? reject(err) : resolve()))
  );

const getColumns = (table) =>
  new Promise((resolve, reject) =>
    db.all(`PRAGMA table_info(${table})`, (err, rows) =>
      err ? reject(err) : resolve((rows || []).map((r) => r.name))
    )
  );

const addColumnIfMissing = async (table, column, def) => {
  const cols = await getColumns(table);
  if (!cols.length) return; // table doesn't exist
  if (!cols.includes(column)) {
    await run(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
    console.log(`  + ${table}.${column}`);
  }
};

const newTables = {
  devices: `CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    deviceId TEXT NOT NULL,
    deviceName TEXT NOT NULL,
    platform TEXT NOT NULL,
    deviceModel TEXT,
    osVersion TEXT,
    appVersion TEXT,
    lastActive DATETIME DEFAULT CURRENT_TIMESTAMP,
    isActive INTEGER DEFAULT 1,
    pushToken TEXT,
    userId TEXT NOT NULL
  )`,
  user_keys: `CREATE TABLE IF NOT EXISTS user_keys (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    keyType TEXT NOT NULL,
    keyId TEXT NOT NULL,
    publicKey TEXT NOT NULL,
    privateKey TEXT,
    signature TEXT,
    deviceId TEXT,
    isActive INTEGER DEFAULT 1,
    keyVersion INTEGER DEFAULT 1,
    expiresAt DATETIME,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  message_encryption_keys: `CREATE TABLE IF NOT EXISTS message_encryption_keys (
    id TEXT PRIMARY KEY,
    messageId TEXT NOT NULL,
    senderKeyId TEXT NOT NULL,
    receiverKeyId TEXT NOT NULL,
    sessionKey TEXT NOT NULL,
    keyVersion INTEGER DEFAULT 1,
    expiresAt DATETIME,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  user_sessions: `CREATE TABLE IF NOT EXISTS user_sessions (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    sessionId TEXT NOT NULL,
    deviceFingerprint TEXT,
    ipAddress TEXT,
    userAgent TEXT,
    location TEXT,
    isActive INTEGER DEFAULT 1,
    lastActivity DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  user_tokens: `CREATE TABLE IF NOT EXISTS user_tokens (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    tokenType TEXT NOT NULL,
    token TEXT NOT NULL,
    scope TEXT,
    expiresAt DATETIME,
    isRevoked INTEGER DEFAULT 0,
    revokedAt DATETIME,
    deviceId TEXT,
    metadata TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  user_roles: `CREATE TABLE IF NOT EXISTS user_roles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    permissions TEXT,
    isSystemRole INTEGER DEFAULT 0,
    isDefault INTEGER DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  user_role_assignments: `CREATE TABLE IF NOT EXISTS user_role_assignments (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    assignedBy TEXT,
    assignedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME,
    isActive INTEGER DEFAULT 1
  )`,
  user_permissions: `CREATE TABLE IF NOT EXISTS user_permissions (
    id TEXT PRIMARY KEY,
    userId TEXT,
    roleId TEXT,
    resource TEXT NOT NULL,
    action TEXT NOT NULL,
    conditions TEXT,
    isGranted INTEGER DEFAULT 1,
    grantedBy TEXT,
    grantedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME
  )`,
  message_receipts: `CREATE TABLE IF NOT EXISTS message_receipts (
    id TEXT PRIMARY KEY,
    messageId TEXT NOT NULL,
    userId TEXT NOT NULL,
    receiptType TEXT NOT NULL,
    receivedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  message_mentions: `CREATE TABLE IF NOT EXISTS message_mentions (
    id TEXT PRIMARY KEY,
    messageId TEXT NOT NULL,
    mentionedUserId TEXT NOT NULL,
    mentionedBy TEXT NOT NULL,
    isRead INTEGER DEFAULT 0,
    readAt DATETIME,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  group_roles: `CREATE TABLE IF NOT EXISTS group_roles (
    id TEXT PRIMARY KEY,
    groupId TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    permissions TEXT,
    isDefault INTEGER DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  group_role_assignments: `CREATE TABLE IF NOT EXISTS group_role_assignments (
    id TEXT PRIMARY KEY,
    groupId TEXT NOT NULL,
    userId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    assignedBy TEXT,
    assignedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME,
    isActive INTEGER DEFAULT 1
  )`,
  group_permissions: `CREATE TABLE IF NOT EXISTS group_permissions (
    id TEXT PRIMARY KEY,
    groupId TEXT,
    roleId TEXT,
    userId TEXT,
    resource TEXT NOT NULL,
    action TEXT NOT NULL,
    conditions TEXT,
    isGranted INTEGER DEFAULT 1,
    grantedBy TEXT,
    grantedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME
  )`,
  api_keys: `CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    name TEXT NOT NULL,
    keyPrefix TEXT NOT NULL,
    apiKeyHash TEXT NOT NULL,
    scopes TEXT,
    rateLimit INTEGER DEFAULT 1000,
    rateLimitPeriod TEXT DEFAULT 'hour',
    ipAddressWhitelist TEXT,
    isActive INTEGER DEFAULT 1,
    expiresAt DATETIME,
    lastUsedAt DATETIME,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  api_usage: `CREATE TABLE IF NOT EXISTS api_usage (
    id TEXT PRIMARY KEY,
    apiKeyId TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    method TEXT NOT NULL,
    statusCode INTEGER,
    responseTime INTEGER,
    requestSize INTEGER,
    responseSize INTEGER,
    ipAddress TEXT,
    userAgent TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  api_webhooks: `CREATE TABLE IF NOT EXISTS api_webhooks (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    events TEXT NOT NULL,
    secret TEXT,
    isActive INTEGER DEFAULT 1,
    retryCount INTEGER DEFAULT 3,
    timeout INTEGER DEFAULT 30,
    headers TEXT,
    lastTriggeredAt DATETIME,
    lastSuccessAt DATETIME,
    lastFailureAt DATETIME,
    failureCount INTEGER DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  businesses: `CREATE TABLE IF NOT EXISTS businesses (
    id TEXT PRIMARY KEY,
    ownerId TEXT NOT NULL,
    businessName TEXT NOT NULL,
    businessType TEXT,
    description TEXT,
    logo TEXT,
    coverImage TEXT,
    category TEXT,
    industry TEXT,
    website TEXT,
    email TEXT,
    phone TEXT,
    address TEXT,
    city TEXT,
    state TEXT,
    country TEXT,
    postalCode TEXT,
    taxId TEXT,
    registrationNumber TEXT,
    isVerified INTEGER DEFAULT 0,
    verificationStatus TEXT DEFAULT 'pending',
    verificationDocuments TEXT,
    businessHours TEXT,
    timezone TEXT,
    settings TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  business_catalogs: `CREATE TABLE IF NOT EXISTS business_catalogs (
    id TEXT PRIMARY KEY,
    businessId TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    isActive INTEGER DEFAULT 1,
    sortOrder INTEGER DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  business_products: `CREATE TABLE IF NOT EXISTS business_products (
    id TEXT PRIMARY KEY,
    businessId TEXT NOT NULL,
    catalogId TEXT,
    name TEXT NOT NULL,
    description TEXT,
    sku TEXT,
    barcode TEXT,
    price REAL,
    comparePrice REAL,
    costPrice REAL,
    currency TEXT DEFAULT 'USD',
    images TEXT,
    videos TEXT,
    attributes TEXT,
    variants TEXT,
    inventory INTEGER DEFAULT 0,
    lowStockThreshold INTEGER DEFAULT 10,
    weight REAL,
    weightUnit TEXT,
    dimensions TEXT,
    isActive INTEGER DEFAULT 1,
    isFeatured INTEGER DEFAULT 0,
    sortOrder INTEGER DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  tenants: `CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    ownerId TEXT NOT NULL,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    description TEXT,
    plan TEXT DEFAULT 'basic',
    status TEXT DEFAULT 'active',
    maxUsers INTEGER DEFAULT 100,
    maxStorageGB INTEGER DEFAULT 10,
    maxApisPerDay INTEGER DEFAULT 10000,
    customDomainEnabled INTEGER DEFAULT 0,
    customBrandingEnabled INTEGER DEFAULT 0,
    dedicatedDatabaseEnabled INTEGER DEFAULT 0,
    dedicatedInfrastructureEnabled INTEGER DEFAULT 0,
    trialEndsAt DATETIME,
    subscriptionEndsAt DATETIME,
    settings TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  tenant_configurations: `CREATE TABLE IF NOT EXISTS tenant_configurations (
    id TEXT PRIMARY KEY,
    tenantId TEXT NOT NULL,
    configKey TEXT NOT NULL,
    configValue TEXT,
    configType TEXT DEFAULT 'string',
    isEncrypted INTEGER DEFAULT 0,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  tenant_branding: `CREATE TABLE IF NOT EXISTS tenant_branding (
    id TEXT PRIMARY KEY,
    tenantId TEXT NOT NULL,
    logo TEXT,
    favicon TEXT,
    primaryColor TEXT,
    secondaryColor TEXT,
    accentColor TEXT,
    backgroundColor TEXT,
    textColor TEXT,
    font TEXT,
    customCSS TEXT,
    customJS TEXT,
    loginLogo TEXT,
    loginBackground TEXT,
    emailLogo TEXT,
    emailHeaderColor TEXT,
    emailFooterText TEXT,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  consent_records: `CREATE TABLE IF NOT EXISTS consent_records (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    consentType TEXT NOT NULL,
    consentVersion TEXT NOT NULL,
    isConsented INTEGER NOT NULL,
    consentedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    ipAddress TEXT,
    userAgent TEXT,
    metadata TEXT
  )`,
  data_retention_policies: `CREATE TABLE IF NOT EXISTS data_retention_policies (
    id TEXT PRIMARY KEY,
    policyName TEXT NOT NULL,
    dataType TEXT NOT NULL,
    retentionPeriod INTEGER NOT NULL,
    retentionUnit TEXT DEFAULT 'days',
    actionAfterRetention TEXT DEFAULT 'delete',
    isGlobal INTEGER DEFAULT 1,
    isActive INTEGER DEFAULT 1,
    description TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  comprehensive_audit_logs: `CREATE TABLE IF NOT EXISTS comprehensive_audit_logs (
    id TEXT PRIMARY KEY,
    userId TEXT,
    action TEXT NOT NULL,
    resourceType TEXT,
    resourceId TEXT,
    details TEXT,
    ipAddress TEXT,
    userAgent TEXT,
    location TEXT,
    severity TEXT DEFAULT 'info',
    category TEXT,
    tags TEXT,
    metadata TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  data_export_requests: `CREATE TABLE IF NOT EXISTS data_export_requests (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    requestedBy TEXT,
    requestedAt DATETIME,
    completedAt DATETIME,
    fileUrl TEXT,
    expiresAt DATETIME,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  data_deletion_requests: `CREATE TABLE IF NOT EXISTS data_deletion_requests (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    reason TEXT,
    status TEXT DEFAULT 'pending',
    requestedBy TEXT,
    requestedAt DATETIME,
    scheduledFor DATETIME,
    cancelledAt DATETIME,
    completedAt DATETIME,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
};

const newColumns = {
  users: {
    blockedUsers: 'TEXT',
    googleId: 'TEXT',
    appleId: 'TEXT',
    twoFactorMethod: 'TEXT',
    profilePhotoPrivacy: "TEXT DEFAULT 'everyone'",
    lastSeenPrivacy: "TEXT DEFAULT 'everyone'",
    statusMessagePrivacy: "TEXT DEFAULT 'everyone'",
    avatar: 'TEXT',
    pushToken: 'TEXT',
    notifPrefs: 'TEXT',
  },
  chats: {
    isPinned: 'INTEGER DEFAULT 0',
    isArchived: 'INTEGER DEFAULT 0',
    isMuted: 'INTEGER DEFAULT 0',
    mutedUntil: 'DATETIME',
    autoDeleteDays: 'INTEGER DEFAULT 0',
    memberPrefs: 'TEXT',
  },
  groups: {
    lastMessageAt: 'DATETIME',
  },
  group_messages: {
    duration: 'INTEGER',
    isEdited: 'INTEGER DEFAULT 0',
    editedAt: 'DATETIME',
    isDeleted: 'INTEGER DEFAULT 0',
    isPinned: 'INTEGER DEFAULT 0',
    replyTo: 'TEXT',
    forwardedFrom: 'TEXT',
    isStarred: 'INTEGER DEFAULT 0',
    updatedAt: 'DATETIME',
  },
  messages: {
    receiverId: 'TEXT',
    type: 'TEXT',
    encrypted: 'INTEGER DEFAULT 0',
    disappearAfter: 'INTEGER',
    disappearAt: 'DATETIME',
  },
  channels: {
    avatar: 'TEXT',
    coverImage: 'TEXT',
    isVerified: 'INTEGER DEFAULT 0',
    isOfficial: 'INTEGER DEFAULT 0',
    language: 'TEXT',
    country: 'TEXT',
    settings: 'TEXT',
    monetizationEnabled: 'INTEGER DEFAULT 0',
  },
  calls: {
    participants: 'TEXT',
    signalingData: 'TEXT',
  },
};

(async () => {
  try {
    console.log('Creating missing tables...');
    for (const [name, ddl] of Object.entries(newTables)) {
      await run(ddl);
    }
    console.log('Tables done.');

    console.log('Adding missing columns...');
    for (const [table, cols] of Object.entries(newColumns)) {
      for (const [col, def] of Object.entries(cols)) {
        await addColumnIfMissing(table, col, def);
      }
    }
    console.log('Columns done.');
    console.log('Migration completed successfully.');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  } finally {
    db.close();
  }
})();
