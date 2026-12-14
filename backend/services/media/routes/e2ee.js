const express = require('express');
const router = express.Router();
const e2eeController = require('../controllers/e2eeController');
const { authenticate } = require('../../../shared/middleware/auth');
const { rateLimiter } = require('../../../shared/middleware/redisRateLimit');

/**
 * E2EE Routes
 */

// Initialize E2EE for a user
router.post('/initialize', authenticate, rateLimiter('general'), e2eeController.initializeE2EE);

// Get public keys for key exchange
router.get('/keys/:userId', rateLimiter('general'), e2eeController.getPublicKeys);

// Rotate user keys
router.post('/rotate', authenticate, rateLimiter('general'), e2eeController.rotateKeys);

// Get user's stored keys
router.get('/keys', authenticate, rateLimiter('general'), e2eeController.getUserKeys);

// Encrypt a message
router.post('/encrypt', authenticate, rateLimiter('messaging'), e2eeController.encryptMessage);

// Decrypt a message
router.post('/decrypt', authenticate, rateLimiter('messaging'), e2eeController.decryptMessage);

// Delete user keys
router.delete('/keys/:keyId', authenticate, rateLimiter('general'), e2eeController.deleteKeys);

module.exports = router;
