const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const router = express.Router();
const { authenticate, isAdmin } = require('../../../shared/middleware/auth');
const messageController = require('../controllers/messageController');

const voiceDir = path.join(__dirname, '..', '..', '..', 'uploads', 'voice');
fs.mkdirSync(voiceDir, { recursive: true });
const voiceUpload = multer({
  storage: multer.diskStorage({
    destination: voiceDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname) || '.m4a'}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
});

// Get all messages with filtering and pagination
router.get('/', authenticate, isAdmin, messageController.getAllMessages);

// Get message details
router.get('/:messageId', authenticate, isAdmin, messageController.getMessage);

// Delete message
router.delete('/:messageId', authenticate, isAdmin, messageController.deleteMessage);

// Reply to message
router.post('/:messageId/reply', authenticate, isAdmin, messageController.replyToMessage);

// Forward message
router.post('/:messageId/forward', authenticate, isAdmin, messageController.forwardMessage);

// Get message reactions
router.get('/:messageId/reactions', authenticate, isAdmin, messageController.getMessageReactions);

// Add message reaction
router.post('/:messageId/reactions', authenticate, isAdmin, messageController.addMessageReaction);

// Search messages
router.get('/search/:query', authenticate, isAdmin, messageController.searchMessages);

// Set disappearing messages
router.post('/:messageId/disappear', authenticate, isAdmin, messageController.setDisappearingMessages);

// Disable disappearing messages
router.delete('/:messageId/disappear', authenticate, isAdmin, messageController.disableDisappearingMessages);

// Voice message routes
router.post('/voice/upload', authenticate, voiceUpload.single('audio'), messageController.uploadVoiceMessage);
router.get('/:messageId/voice', authenticate, messageController.getVoiceMessage);

module.exports = router;
