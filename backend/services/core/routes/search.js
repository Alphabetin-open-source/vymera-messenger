const express = require('express');
const router = express.Router();
const searchController = require('../controllers/searchController');
const { authenticate } = require('../../../shared/middleware/auth');
const { rateLimiter } = require('../../../shared/middleware/redisRateLimit');

/**
 * Search Routes
 */

// Search messages
router.get('/messages', authenticate, rateLimiter('general'), searchController.searchMessages);

// Search channels
router.get('/channels', rateLimiter('general'), searchController.searchChannels);

// Search users
router.get('/users', rateLimiter('general'), searchController.searchUsers);

// Reindex all data (admin only)
router.post('/reindex', authenticate, rateLimiter('admin'), searchController.reindexAll);

module.exports = router;
