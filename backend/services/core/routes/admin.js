const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const adminController = require('../controllers/adminController');
const { authenticate, isAdmin } = require('../../../shared/middleware/auth');
const { loginLimiter } = require('../../../shared/middleware/rateLimit');

router.post('/login', loginLimiter, authController.adminLogin);
router.post('/forgot-password', loginLimiter, adminController.forgotAdminPassword);
router.post('/reset-password', loginLimiter, adminController.resetAdminPassword);
router.put('/profile', authenticate, isAdmin, adminController.updateAdminProfile);

router.get('/dashboard', authenticate, isAdmin, adminController.getDashboard);

router.get('/users', authenticate, isAdmin, adminController.getUsers);
router.get('/users/:userId', authenticate, isAdmin, adminController.getUser);
router.put('/users/:userId/verify', authenticate, isAdmin, adminController.verifyUser);
router.put('/users/:userId/suspend', authenticate, isAdmin, adminController.suspendUser);
router.put('/users/:userId/unsuspend', authenticate, isAdmin, adminController.unsuspendUser);
router.put('/users/:userId/block', authenticate, isAdmin, adminController.blockUser);
router.put('/users/:userId/unblock', authenticate, isAdmin, adminController.unblockUser);
router.delete('/users/:userId', authenticate, isAdmin, adminController.deleteUser);

router.get('/reports', authenticate, isAdmin, adminController.getReports);
router.get('/reports/:reportId', authenticate, isAdmin, adminController.getReport);
router.put('/reports/:reportId/action', authenticate, isAdmin, adminController.takeReportAction);

router.get('/analytics/users', authenticate, isAdmin, adminController.getUserAnalytics);
router.get('/analytics/messages', authenticate, isAdmin, adminController.getMessageAnalytics);
router.get('/analytics/calls', authenticate, isAdmin, adminController.getCallAnalytics);

router.get('/support/tickets', authenticate, isAdmin, adminController.listSupportTickets);
router.get('/support/tickets/:id', authenticate, isAdmin, adminController.getSupportTicket);
router.post('/support/tickets/:id/reply', authenticate, isAdmin, adminController.replySupportTicket);

router.get('/system/status', authenticate, isAdmin, adminController.getSystemStatus);
router.get('/system/logs', authenticate, isAdmin, adminController.getSystemLogs);

router.get('/groups', authenticate, isAdmin, adminController.listGroups);
router.delete('/groups/:groupId', authenticate, isAdmin, adminController.deleteGroup);

module.exports = router;
