const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const router = express.Router();
const { authenticate } = require('../../../shared/middleware/auth');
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

// NOTE: Vymera is end-to-end encrypted — admins must never read, search,
// reply to, forward or react to user messages. No admin message routes exist.

// Voice message routes
router.post('/voice/upload', authenticate, voiceUpload.single('audio'), messageController.uploadVoiceMessage);
router.get('/:messageId/voice', authenticate, messageController.getVoiceMessage);

module.exports = router;
