const { Client } = require('@opensearch-project/opensearch');
const pool = require('../../../shared/db/connection');

/**
 * OpenSearch Service
 * Provides full-text search capabilities for messages and content
 */

// Initialize OpenSearch client
const client = new Client({
  node: process.env.OPENSEARCH_URL || 'http://localhost:9200',
  auth: {
    username: process.env.OPENSEARCH_USERNAME || 'admin',
    password: process.env.OPENSEARCH_PASSWORD || 'admin'
  },
  ssl: {
    rejectUnauthorized: false // For development only
  }
});

// Index names
const INDICES = {
  MESSAGES: 'vymera-messages',
  GROUP_MESSAGES: 'vymera-group-messages',
  CHANNELS: 'vymera-channels',
  USERS: 'vymera-users',
  GROUPS: 'vymera-groups'
};

/**
 * Initialize OpenSearch indices
 */
async function initializeIndices() {
  try {
    // Messages index
    await createIndexIfNotExists(INDICES.MESSAGES, {
      mappings: {
        properties: {
          messageId: { type: 'keyword' },
          senderId: { type: 'keyword' },
          receiverId: { type: 'keyword' },
          content: { type: 'text', analyzer: 'standard' },
          messageType: { type: 'keyword' },
          mediaType: { type: 'keyword' },
          timestamp: { type: 'date' },
          isDeleted: { type: 'boolean' }
        }
      }
    });
    
    // Group messages index
    await createIndexIfNotExists(INDICES.GROUP_MESSAGES, {
      mappings: {
        properties: {
          messageId: { type: 'keyword' },
          groupId: { type: 'keyword' },
          senderId: { type: 'keyword' },
          content: { type: 'text', analyzer: 'standard' },
          messageType: { type: 'keyword' },
          mediaType: { type: 'keyword' },
          timestamp: { type: 'date' },
          isDeleted: { type: 'boolean' }
        }
      }
    });
    
    // Channels index
    await createIndexIfNotExists(INDICES.CHANNELS, {
      mappings: {
        properties: {
          channelId: { type: 'keyword' },
          ownerId: { type: 'keyword' },
          name: { type: 'text', analyzer: 'standard' },
          description: { type: 'text', analyzer: 'standard' },
          category: { type: 'keyword' },
          tags: { type: 'keyword' },
          isPublic: { type: 'boolean' },
          subscriberCount: { type: 'integer' },
          createdAt: { type: 'date' }
        }
      }
    });
    
    // Users index
    await createIndexIfNotExists(INDICES.USERS, {
      mappings: {
        properties: {
          userId: { type: 'keyword' },
          username: { type: 'text', analyzer: 'standard' },
          fullName: { type: 'text', analyzer: 'standard' },
          bio: { type: 'text', analyzer: 'standard' },
          email: { type: 'keyword' },
          countryCode: { type: 'keyword' },
          isVerified: { type: 'boolean' },
          createdAt: { type: 'date' }
        }
      }
    });
    
    // Groups index
    await createIndexIfNotExists(INDICES.GROUPS, {
      mappings: {
        properties: {
          groupId: { type: 'keyword' },
          ownerId: { type: 'keyword' },
          name: { type: 'text', analyzer: 'standard' },
          description: { type: 'text', analyzer: 'standard' },
          category: { type: 'keyword' },
          memberCount: { type: 'integer' },
          isPublic: { type: 'boolean' },
          createdAt: { type: 'date' }
        }
      }
    });
    
    console.log('OpenSearch indices initialized successfully');
  } catch (error) {
    console.error('Error initializing OpenSearch indices:', error);
    throw error;
  }
}

/**
 * Create index if it doesn't exist
 */
async function createIndexIfNotExists(indexName, body) {
  try {
    const exists = await client.indices.exists({ index: indexName });
    
    if (!exists) {
      await client.indices.create({ index: indexName, body });
      console.log(`Created index: ${indexName}`);
    }
  } catch (error) {
    console.error(`Error creating index ${indexName}:`, error);
    throw error;
  }
}

/**
 * Index a message
 */
async function indexMessage(messageData) {
  try {
    const indexName = messageData.groupId ? INDICES.GROUP_MESSAGES : INDICES.MESSAGES;
    
    await client.index({
      index: indexName,
      id: messageData.messageId,
      body: {
        messageId: messageData.messageId,
        senderId: messageData.senderId,
        receiverId: messageData.receiverId || null,
        groupId: messageData.groupId || null,
        content: messageData.content,
        messageType: messageData.messageType || 'text',
        mediaType: messageData.mediaType || null,
        timestamp: messageData.timestamp || new Date(),
        isDeleted: false
      }
    });
    
    return { success: true };
  } catch (error) {
    console.error('Error indexing message:', error);
    throw error;
  }
}

/**
 * Search messages
 */
async function searchMessages(query, options = {}) {
  try {
    const {
      userId,
      groupId,
      limit = 20,
      offset = 0,
      startDate,
      endDate,
      messageType
    } = options;
    
    const indexName = groupId ? INDICES.GROUP_MESSAGES : INDICES.MESSAGES;
    
    const searchBody = {
      query: {
        bool: {
          must: [
            {
              multi_match: {
                query: query,
                fields: ['content'],
                fuzziness: 'AUTO'
              }
            }
          ],
          filter: [
            { term: { isDeleted: false } }
          ]
        }
      },
      size: limit,
      from: offset,
      sort: [
        { timestamp: { order: 'desc' } }
      ]
    };
    
    // Add user filter
    if (userId) {
      searchBody.query.bool.filter.push({
        bool: {
          should: [
            { term: { senderId: userId } },
            { term: { receiverId: userId } }
          ]
        }
      });
    }
    
    // Add group filter
    if (groupId) {
      searchBody.query.bool.filter.push({ term: { groupId: groupId } });
    }
    
    // Add date range filter
    if (startDate || endDate) {
      searchBody.query.bool.filter.push({
        range: {
          timestamp: {
            gte: startDate,
            lte: endDate
          }
        }
      });
    }
    
    // Add message type filter
    if (messageType) {
      searchBody.query.bool.filter.push({ term: { messageType: messageType } });
    }
    
    const response = await client.search({
      index: indexName,
      body: searchBody
    });
    
    return {
      total: response.hits.total.value,
      results: response.hits.hits.map(hit => ({
        messageId: hit._source.messageId,
        senderId: hit._source.senderId,
        receiverId: hit._source.receiverId,
        groupId: hit._source.groupId,
        content: hit._source.content,
        messageType: hit._source.messageType,
        timestamp: hit._source.timestamp,
        score: hit._score
      }))
    };
  } catch (error) {
    console.warn('OpenSearch message search unavailable, using database:', error.message);
    return searchMessagesSql(query, options);
  }
}

/**
 * Index a channel
 */
async function indexChannel(channelData) {
  try {
    await client.index({
      index: INDICES.CHANNELS,
      id: channelData.channelId,
      body: {
        channelId: channelData.channelId,
        ownerId: channelData.ownerId,
        name: channelData.name,
        description: channelData.description,
        category: channelData.category,
        tags: channelData.tags ? channelData.tags.split(',') : [],
        isPublic: channelData.isPublic,
        subscriberCount: channelData.subscriberCount,
        createdAt: channelData.createdAt
      }
    });
    
    return { success: true };
  } catch (error) {
    console.error('Error indexing channel:', error);
    throw error;
  }
}

/**
 * Search channels
 */
async function searchChannels(query, options = {}) {
  try {
    const { limit = 20, offset = 0, category, isPublic } = options;
    
    const searchBody = {
      query: {
        bool: {
          must: [
            {
              multi_match: {
                query: query,
                fields: ['name^2', 'description'],
                fuzziness: 'AUTO'
              }
            }
          ]
        }
      },
      size: limit,
      from: offset,
      sort: [
        { subscriberCount: { order: 'desc' } }
      ]
    };
    
    // Add category filter
    if (category) {
      searchBody.query.bool.filter = searchBody.query.bool.filter || [];
      searchBody.query.bool.filter.push({ term: { category: category } });
    }
    
    // Add public filter
    if (isPublic !== undefined) {
      searchBody.query.bool.filter = searchBody.query.bool.filter || [];
      searchBody.query.bool.filter.push({ term: { isPublic: isPublic } });
    }
    
    const response = await client.search({
      index: INDICES.CHANNELS,
      body: searchBody
    });
    
    return {
      total: response.hits.total.value,
      results: response.hits.hits.map(hit => ({
        channelId: hit._source.channelId,
        ownerId: hit._source.ownerId,
        name: hit._source.name,
        description: hit._source.description,
        category: hit._source.category,
        subscriberCount: hit._source.subscriberCount,
        score: hit._score
      }))
    };
  } catch (error) {
    console.warn('OpenSearch channel search unavailable, using database:', error.message);
    return searchChannelsSql(query, options);
  }
}

/**
 * Index a user
 */
async function indexUser(userData) {
  try {
    await client.index({
      index: INDICES.USERS,
      id: userData.userId,
      body: {
        userId: userData.userId,
        username: userData.username,
        fullName: userData.fullName,
        bio: userData.bio,
        email: userData.email,
        countryCode: userData.countryCode,
        isVerified: userData.isVerified,
        createdAt: userData.createdAt
      }
    });
    
    return { success: true };
  } catch (error) {
    console.error('Error indexing user:', error);
    throw error;
  }
}

/**
 * Search users
 */
async function searchUsers(query, options = {}) {
  try {
    const { limit = 20, offset = 0, countryCode, isVerified } = options;
    
    const searchBody = {
      query: {
        bool: {
          must: [
            {
              multi_match: {
                query: query,
                fields: ['username^3', 'fullName^2', 'bio'],
                fuzziness: 'AUTO'
              }
            }
          ]
        }
      },
      size: limit,
      from: offset
    };
    
    // Add country filter
    if (countryCode) {
      searchBody.query.bool.filter = searchBody.query.bool.filter || [];
      searchBody.query.bool.filter.push({ term: { countryCode: countryCode } });
    }
    
    // Add verified filter
    if (isVerified !== undefined) {
      searchBody.query.bool.filter = searchBody.query.bool.filter || [];
      searchBody.query.bool.filter.push({ term: { isVerified: isVerified } });
    }
    
    const response = await client.search({
      index: INDICES.USERS,
      body: searchBody
    });
    
    return {
      total: response.hits.total.value,
      results: response.hits.hits.map(hit => ({
        userId: hit._source.userId,
        username: hit._source.username,
        fullName: hit._source.fullName,
        bio: hit._source.bio,
        isVerified: hit._source.isVerified,
        score: hit._score
      }))
    };
  } catch (error) {
    console.warn('OpenSearch user search unavailable, using database:', error.message);
    return searchUsersSql(query, options);
  }
}

const likeTerm = (query) => `%${String(query || '').replace(/[%_]/g, '')}%`;
const clampLimit = (n) => Math.min(Math.max(parseInt(n, 10) || 20, 1), 50);

async function searchMessagesSql(query, options = {}) {
  const limit = clampLimit(options.limit);
  const offset = Math.max(parseInt(options.offset, 10) || 0, 0);
  const like = likeTerm(query);

  if (options.groupId) {
    const [rows] = await pool.execute(
      `SELECT * FROM group_messages
       WHERE groupId = ? AND IFNULL(isDeleted, 0) = 0 AND content LIKE ?
       ORDER BY createdAt DESC LIMIT ? OFFSET ?`,
      [options.groupId, like, limit, offset]
    );
    return {
      total: rows.length,
      results: rows.map((r) => ({
        messageId: r.id,
        senderId: r.senderId,
        groupId: r.groupId,
        content: null,
        messageType: r.messageType,
        timestamp: r.createdAt,
        score: 1,
      })),
    };
  }

  if (!options.userId) return { total: 0, results: [] };

  const params = [like, options.userId, options.userId];
  let sql = `SELECT m.* FROM messages m
    INNER JOIN chats c ON c.id = m.chatId
    WHERE IFNULL(m.isDeleted, 0) = 0 AND m.content LIKE ?
      AND (c.senderId = ? OR c.receiverId = ?)`;
  if (options.messageType) {
    sql += ' AND m.messageType = ?';
    params.push(options.messageType);
  }
  sql += ' ORDER BY m.createdAt DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  const [rows] = await pool.execute(sql, params);
  return {
    total: rows.length,
    results: rows.map((r) => ({
      messageId: r.id,
      senderId: r.senderId,
      content: null,
      messageType: r.messageType,
      timestamp: r.createdAt,
      score: 1,
    })),
  };
}

async function searchChannelsSql(query, options = {}) {
  const limit = clampLimit(options.limit);
  const offset = Math.max(parseInt(options.offset, 10) || 0, 0);
  const like = likeTerm(query);
  const params = [like, like, like];
  let sql = `SELECT * FROM channels
    WHERE (name LIKE ? OR IFNULL(description, '') LIKE ? OR IFNULL(username, '') LIKE ?)`;
  if (options.category) {
    sql += ' AND category = ?';
    params.push(options.category);
  }
  if (options.isPublic === true) sql += ' AND IFNULL(isPublic, 1) = 1';
  sql += ' ORDER BY subscriberCount DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  const [rows] = await pool.execute(sql, params);
  return {
    total: rows.length,
    results: rows.map((r) => ({
      channelId: r.id,
      ownerId: r.ownerId,
      name: r.name,
      description: r.description,
      category: r.category,
      subscriberCount: r.subscriberCount,
      score: 1,
    })),
  };
}

async function searchUsersSql(query, options = {}) {
  const limit = clampLimit(options.limit);
  const offset = Math.max(parseInt(options.offset, 10) || 0, 0);
  const like = likeTerm(query);
  const params = [like, like, like];
  let sql = `SELECT id, username, fullName, bio, isMobileVerified FROM users
    WHERE IFNULL(isBlocked, 0) = 0 AND IFNULL(isSuspended, 0) = 0
      AND (IFNULL(username, '') LIKE ? OR IFNULL(fullName, '') LIKE ? OR IFNULL(alphaId, '') LIKE ?)`;
  if (options.countryCode) {
    sql += ' AND countryCode = ?';
    params.push(options.countryCode);
  }
  sql += ' ORDER BY fullName LIMIT ? OFFSET ?';
  params.push(limit, offset);
  const [rows] = await pool.execute(sql, params);
  return {
    total: rows.length,
    results: rows.map((r) => ({
      userId: r.id,
      username: r.username,
      fullName: r.fullName,
      bio: r.bio,
      isVerified: !!r.isMobileVerified,
      score: 1,
    })),
  };
}

/**
 * Delete document from index
 */
async function deleteDocument(indexName, documentId) {
  try {
    await client.delete({
      index: indexName,
      id: documentId
    });
    
    return { success: true };
  } catch (error) {
    console.error('Error deleting document:', error);
    throw error;
  }
}

/**
 * Bulk index documents
 */
async function bulkIndex(documents) {
  try {
    const body = [];
    
    documents.forEach(doc => {
      body.push({ index: { _index: doc.index, _id: doc.id } });
      body.push(doc.body);
    });
    
    await client.bulk({ body });
    
    return { success: true };
  } catch (error) {
    console.error('Error bulk indexing:', error);
    throw error;
  }
}

module.exports = {
  client,
  INDICES,
  initializeIndices,
  indexMessage,
  searchMessages,
  indexChannel,
  searchChannels,
  indexUser,
  searchUsers,
  deleteDocument,
  bulkIndex
};
