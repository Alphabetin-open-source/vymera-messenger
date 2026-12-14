const express = require('express');
const router = express.Router();
const groupController = require('../controllers/groupController');
const { authenticate } = require('../../../shared/middleware/auth');

// Group management
router.get('/', authenticate, groupController.getGroups);
router.post('/', authenticate, groupController.createGroup);
router.post('/join/:code', authenticate, groupController.joinByInvite);
router.get('/:groupId/invite', authenticate, groupController.getInvite);
router.get('/:groupId', authenticate, groupController.getGroup);
router.put('/:groupId', authenticate, groupController.updateGroup);
router.delete('/:groupId', authenticate, groupController.deleteGroup);

// Members
router.post('/:groupId/members', authenticate, groupController.addMember);
router.delete('/:groupId/members/:userId', authenticate, groupController.removeMember);
router.put('/:groupId/members/:userId/admin', authenticate, groupController.makeAdmin);
router.delete('/:groupId/members/:userId/admin', authenticate, groupController.removeAdmin);
router.get('/:groupId/members', authenticate, groupController.getMembers);

// Permissions
router.put('/:groupId/permissions', authenticate, groupController.updatePermissions);

// Messages
router.post('/:groupId/messages', authenticate, groupController.sendMessage);
router.get('/:groupId/messages', authenticate, groupController.getMessages);
router.put('/:groupId/messages/:messageId', authenticate, groupController.editMessage);
router.delete('/:groupId/messages/:messageId', authenticate, groupController.deleteMessage);

// Pinned messages
router.post('/:groupId/pin-message', authenticate, groupController.pinMessage);
router.delete('/:groupId/pin-message/:messageId', authenticate, groupController.unpinMessage);
router.get('/:groupId/pinned-messages', authenticate, groupController.getPinnedMessages);

// Group actions
router.put('/:groupId/leave', authenticate, groupController.leaveGroup);
router.put('/:groupId/mute', authenticate, groupController.muteGroup);
router.put('/:groupId/archive', authenticate, groupController.archiveGroup);

module.exports = router;
