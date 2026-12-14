const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { authenticate } = require('../../../shared/middleware/auth');

// User profile
router.get('/profile', authenticate, userController.getProfile);
router.put('/profile', authenticate, userController.updateProfile);
router.put('/profile-picture', authenticate, userController.updateProfilePicture);

// Username
router.get('/check-username/:username', userController.checkUsername);
router.put('/username', authenticate, userController.updateUsername);

// Phone book: which of these numbers already have an account.
router.post('/match-contacts', authenticate, userController.matchContacts);

// Search users
router.get('/search', authenticate, userController.searchUsers);
router.get('/search/by-alpha-id/:alphaId', authenticate, userController.searchByAlphaId);
router.get('/search/by-username/:username', authenticate, userController.searchByUsername);

// Privacy settings
router.put('/privacy', authenticate, userController.updatePrivacySettings);
router.put('/notif-prefs', authenticate, userController.updateNotifPrefs);

// Block/Unblock
router.post('/block/:userId', authenticate, userController.blockUser);
router.post('/unblock/:userId', authenticate, userController.unblockUser);
router.get('/blocked', authenticate, userController.getBlockedUsers);

// Device management
router.get('/devices', authenticate, userController.getDevices);
router.post('/devices', authenticate, userController.registerDevice);
router.delete('/devices/:deviceId', authenticate, userController.removeDevice);

// Status and alerts for a phone whose app has been swiped away.
router.put('/status', authenticate, userController.updateStatus);
router.get('/alerts', authenticate, userController.pullAlerts);

// Chat backup (WhatsApp-style per-user backup/restore)
router.post('/backup', authenticate, userController.saveChatBackup);
router.get('/backup', authenticate, userController.getChatBackup);

// Account lifecycle (Profile → Delete Account calls this path)
router.post('/account/delete', authenticate, userController.deleteAccount);
router.get('/account/export', authenticate, userController.exportAccount);
router.get('/me/qr.png', authenticate, userController.myQrPng);

// Encrypted Vault sync (device change safe — ciphertext only)
router.put('/vault', authenticate, userController.saveVault);
router.get('/vault', authenticate, userController.getVault);

module.exports = router;
