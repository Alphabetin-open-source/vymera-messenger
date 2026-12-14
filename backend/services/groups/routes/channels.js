const express = require('express');
const router = express.Router();
const channelController = require('../controllers/channelController');
const { authenticate, optionalAuthenticate, isAdmin } = require('../../../shared/middleware/auth');

router.get('/', optionalAuthenticate, channelController.listChannels);
router.get('/mine', authenticate, channelController.myChannels);
router.post('/', authenticate, channelController.createChannel);
router.post('/ensure-official', authenticate, isAdmin, async (req, res) => {
  try {
    const id = await channelController.ensureOfficialChannel();
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Could not create official channel (no admin owner available).',
      });
    }
    const [rows] = await require('../../../shared/db/connection').execute('SELECT * FROM channels WHERE id = ?', [id]);
    res.json({ success: true, channelId: id, channel: rows[0] || null });
  } catch (e) {
    console.error('ensure-official', e);
    res.status(500).json({ success: false, message: 'Failed to ensure official channel' });
  }
});
router.get('/join/:username', authenticate, channelController.joinByUsername);
router.post('/join/:username', authenticate, channelController.joinByUsername);
router.get('/:channelId/invite', optionalAuthenticate, channelController.getInvite);
router.get('/:channelId', optionalAuthenticate, channelController.getChannel);
router.put('/:channelId', authenticate, channelController.updateChannel);
router.delete('/:channelId', authenticate, channelController.deleteChannel);
router.post('/:channelId/subscribe', authenticate, channelController.subscribeToChannel);
router.delete('/:channelId/unsubscribe', authenticate, channelController.unsubscribeFromChannel);
router.get('/:channelId/subscribers', authenticate, channelController.getChannelSubscribers);
router.post('/:channelId/posts', authenticate, channelController.createChannelPost);
router.get('/:channelId/posts', optionalAuthenticate, channelController.getChannelPosts);

module.exports = router;
