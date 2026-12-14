const express = require('express');
const router = express.Router();
const { authenticate } = require('../../../shared/middleware/auth');
const blockingController = require('../controllers/blockingController');

// Block user
router.post('/block', authenticate, blockingController.blockUser);

// Unblock user
router.post('/unblock', authenticate, blockingController.unblockUser);

// Get blocked users
router.get('/blocked', authenticate, blockingController.getBlockedUsers);

// Report user
router.post('/report', authenticate, blockingController.reportUser);

// Get reports
router.get('/reports', authenticate, blockingController.getReports);

// Get report details
router.get('/reports/:reportId', authenticate, blockingController.getReportDetails);

// Take action on report
router.post('/reports/:reportId/action', authenticate, blockingController.takeReportAction);

module.exports = router;
