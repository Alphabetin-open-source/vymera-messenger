const express = require('express');
const router = express.Router();
const chatController = require('../controllers/chatController');
const callController = require('../../calls/controllers/callController');
const { authenticate } = require('../../../shared/middleware/auth');

// Chat management
router.get('/', authenticate, chatController.getChats);
router.post('/', authenticate, chatController.createChat);
// Must sit above /:chatId or "starred-messages" is treated as a chat id.
router.get('/starred-messages', authenticate, chatController.getStarredMessages);
router.get('/:chatId', authenticate, chatController.getChat);
router.delete('/:chatId', authenticate, chatController.deleteChat);

// Messages
router.post('/:chatId/messages', authenticate, chatController.sendMessage);
router.get('/:chatId/messages', authenticate, chatController.getMessages);
router.put('/:chatId/messages/:messageId', authenticate, chatController.editMessage);
router.delete('/:chatId/messages/:messageId', authenticate, chatController.deleteMessage);

// Message actions
router.post('/:chatId/messages/:messageId/reply', authenticate, chatController.replyToMessage);
router.post('/:chatId/messages/:messageId/react', authenticate, chatController.reactToMessage);
router.post('/:chatId/messages/:messageId/forward', authenticate, chatController.forwardMessage);

// Chat actions
router.put('/:chatId/pin', authenticate, chatController.pinChat);
router.put('/:chatId/archive', authenticate, chatController.archiveChat);
router.put('/:chatId/mute', authenticate, chatController.muteChat);
router.put('/:chatId/favorite', authenticate, chatController.favoriteChat);
router.put('/:chatId/auto-delete', authenticate, chatController.setAutoDelete);
router.post('/:chatId/clear', authenticate, chatController.clearChatMessages);
router.post('/:chatId/mark-read', authenticate, chatController.markAsRead);

// Starred messages
router.post('/:chatId/messages/:messageId/star', authenticate, chatController.starMessage);

// Typing indicator
router.post('/:chatId/typing', authenticate, chatController.setTypingStatus);

// Voice/Video calls (LiveKit)
router.post('/:chatId/call/start', authenticate, callController.startCall);
router.post('/:chatId/call/answer', authenticate, callController.answerCallByChat);
router.post('/:chatId/call/end', authenticate, callController.endCallByChat);
router.post('/:chatId/call/token', authenticate, callController.getCallToken);

module.exports = router;
