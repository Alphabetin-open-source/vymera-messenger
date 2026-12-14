const express = require('express');
const router = express.Router();
const kmsController = require('../controllers/kmsController');
const { authenticate } = require('../../../shared/middleware/auth');
const { rateLimiter } = require('../../../shared/middleware/redisRateLimit');

/**
 * AWS KMS Routes
 */

// Encrypt data using KMS
router.post('/encrypt', authenticate, rateLimiter('general'), kmsController.encryptData);

// Decrypt data using KMS
router.post('/decrypt', authenticate, rateLimiter('general'), kmsController.decryptData);

// Generate a new data key
router.get('/data-key', authenticate, rateLimiter('general'), kmsController.generateDataKey);

// Create a new KMS key (admin only)
router.post('/keys', authenticate, rateLimiter('admin'), kmsController.createKey);

// Get key metadata
router.get('/keys/:keyId', authenticate, rateLimiter('general'), kmsController.getKeyMetadata);

// List all KMS keys (admin only)
router.get('/keys', authenticate, rateLimiter('admin'), kmsController.listKeys);

// Disable a key (admin only)
router.post('/keys/:keyId/disable', authenticate, rateLimiter('admin'), kmsController.disableKey);

// Enable a key (admin only)
router.post('/keys/:keyId/enable', authenticate, rateLimiter('admin'), kmsController.enableKey);

// Generate random number using KMS
router.get('/random', rateLimiter('general'), kmsController.generateRandom);

module.exports = router;
