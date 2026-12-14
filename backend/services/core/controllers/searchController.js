const searchService = require('../services/searchService');

/**
 * Search Controller
 * Handles full-text search using OpenSearch
 */

/**
 * Search messages
 */
const searchMessages = async (req, res) => {
  try {
    const { q } = req.query;
    const userId = req.user?.id;
    const { groupId, limit, offset, startDate, endDate, messageType } = req.query;
    
    if (!q) {
      return res.status(400).json({
        success: false,
        error: 'Search query is required'
      });
    }
    
    const results = await searchService.searchMessages(q, {
      userId,
      groupId,
      limit: parseInt(limit) || 20,
      offset: parseInt(offset) || 0,
      startDate,
      endDate,
      messageType
    });
    
    res.json({
      success: true,
      query: q,
      ...results
    });
  } catch (error) {
    console.error('Error searching messages:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to search messages'
    });
  }
};

/**
 * Search channels
 */
const searchChannels = async (req, res) => {
  try {
    const { q } = req.query;
    const { category, isPublic, limit, offset } = req.query;
    
    if (!q) {
      return res.status(400).json({
        success: false,
        error: 'Search query is required'
      });
    }
    
    const results = await searchService.searchChannels(q, {
      category,
      isPublic: isPublic === 'true',
      limit: parseInt(limit) || 20,
      offset: parseInt(offset) || 0
    });
    
    res.json({
      success: true,
      query: q,
      ...results
    });
  } catch (error) {
    console.error('Error searching channels:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to search channels'
    });
  }
};

/**
 * Search users
 */
const searchUsers = async (req, res) => {
  try {
    const { q } = req.query;
    const { countryCode, isVerified, limit, offset } = req.query;
    
    if (!q) {
      return res.status(400).json({
        success: false,
        error: 'Search query is required'
      });
    }
    
    const results = await searchService.searchUsers(q, {
      countryCode,
      isVerified: isVerified === 'true',
      limit: parseInt(limit) || 20,
      offset: parseInt(offset) || 0
    });
    
    res.json({
      success: true,
      query: q,
      ...results
    });
  } catch (error) {
    console.error('Error searching users:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to search users'
    });
  }
};

/**
 * Reindex all data (admin only)
 */
const reindexAll = async (req, res) => {
  try {
    await searchService.initializeIndices();
    
    res.json({
      success: true,
      message: 'Reindexing completed successfully'
    });
  } catch (error) {
    console.error('Error reindexing:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to reindex data'
    });
  }
};

module.exports = {
  searchMessages,
  searchChannels,
  searchUsers,
  reindexAll
};
