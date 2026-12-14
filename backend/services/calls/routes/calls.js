const express = require('express');
const router = express.Router();
const callController = require('../controllers/callController');
const { authenticate } = require('../../../shared/middleware/auth');

router.post('/group', authenticate, callController.initiateGroupCall);
router.post('/conference', authenticate, callController.startConference);
router.post('/group/:callId/join', authenticate, callController.joinGroupCall);
router.post('/group/:callId/leave', authenticate, callController.leaveGroupCall);
router.get('/group/:callId/link', authenticate, callController.getGroupCallLink);

router.get('/ice-servers', authenticate, (req, res) => {
  try {
    const { buildIceServers } = require('../services/iceServers');
    res.json({ success: true, ...buildIceServers() });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Failed to load ICE servers' });
  }
});

router.post('/', authenticate, callController.initiateCall);
router.post('/:callId/answer', authenticate, callController.answerCall);
router.post('/:callId/reject', authenticate, callController.rejectCall);
router.post('/:callId/end', authenticate, callController.endCall);
router.get('/:callId', authenticate, callController.getCall);
router.get('/', authenticate, callController.getCallHistory);

router.post('/:callId/signal', authenticate, callController.sendSignal);
router.post('/:callId/record/start', authenticate, callController.startCallRecording);
router.post('/:callId/record/stop', authenticate, callController.stopCallRecording);
router.get('/:callId/record/download', authenticate, callController.downloadCallRecording);

module.exports = router;
