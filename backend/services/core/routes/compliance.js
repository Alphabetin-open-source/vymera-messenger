const express = require('express');
const router = express.Router();
const complianceController = require('../controllers/complianceController');
const { authenticate } = require('../../../shared/middleware/auth');
const { rateLimiter } = require('../../../shared/middleware/redisRateLimit');

/**
 * GDPR Compliance Routes
 */

// Request data export (GDPR Right to Export)
router.post('/export', authenticate, rateLimiter('general'), complianceController.requestDataExport);

// Request account deletion (GDPR Right to Delete)
router.post('/delete-account', authenticate, rateLimiter('general'), complianceController.requestAccountDeletion);

// Cancel account deletion request
router.delete('/delete-account/:deletionId', authenticate, rateLimiter('general'), complianceController.cancelAccountDeletion);

// Record user consent
router.post('/consent', authenticate, rateLimiter('general'), complianceController.recordConsent);

// Get user consent history
router.get('/consent-history', authenticate, rateLimiter('general'), complianceController.getConsentHistory);

// Get data retention policies
router.get('/retention-policies', rateLimiter('general'), complianceController.getRetentionPolicies);

module.exports = router;
