const express = require('express');
const router = express.Router();
const { authenticate, isAdmin } = require('../../../shared/middleware/auth');
const backupController = require('../controllers/backupController');

// Create backup
router.post('/create', authenticate, isAdmin, backupController.createBackup);

// Get all backups
router.get('/', authenticate, isAdmin, backupController.getAllBackups);

// Download backup
router.get('/:backupId/download', authenticate, isAdmin, backupController.downloadBackup);

// Restore from backup
router.post('/:backupId/restore', authenticate, isAdmin, backupController.restoreBackup);

// Delete backup
router.delete('/:backupId', authenticate, isAdmin, backupController.deleteBackup);

// Schedule automatic backup
router.post('/schedule', authenticate, isAdmin, backupController.scheduleBackup);

module.exports = router;
