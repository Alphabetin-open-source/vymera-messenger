const express = require('express');
const router = express.Router();
const mediaController = require('../controllers/mediaController');
const { authenticate } = require('../../../shared/middleware/auth');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });

// Upload media
router.post('/upload', authenticate, upload.single('file'), mediaController.uploadMedia);
router.post('/upload/image', authenticate, upload.single('image'), mediaController.uploadImage);
router.post('/upload/video', authenticate, upload.single('video'), mediaController.uploadVideo);
router.post('/upload/audio', authenticate, upload.single('audio'), mediaController.uploadAudio);
router.post('/upload/document', authenticate, upload.single('document'), mediaController.uploadDocument);

// Media operations
router.get('/:mediaId', authenticate, mediaController.getMedia);
router.delete('/:mediaId', authenticate, mediaController.deleteMedia);

// Compression and transcoding
router.post('/compress/image', authenticate, upload.single('image'), mediaController.compressImage);
router.post('/compress/video', authenticate, upload.single('video'), mediaController.compressVideo);
router.get('/transcode/:jobId/status', authenticate, mediaController.getTranscodeStatus);
router.post('/thumbnail', authenticate, mediaController.generateThumbnail);

module.exports = router;
