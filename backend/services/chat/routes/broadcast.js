const express = require('express');
const router = express.Router();
const { authenticate, isAdmin } = require('../../../shared/middleware/auth');
const broadcastController = require('../controllers/broadcastController');

// Create broadcast list
router.post('/', authenticate, isAdmin, broadcastController.createBroadcastList);

// Get all broadcast lists
router.get('/', authenticate, isAdmin, broadcastController.getAllBroadcastLists);

// Get broadcast list details
router.get('/:listId', authenticate, isAdmin, broadcastController.getBroadcastList);

// Update broadcast list
router.put('/:listId', authenticate, isAdmin, broadcastController.updateBroadcastList);

// Delete broadcast list
router.delete('/:listId', authenticate, isAdmin, broadcastController.deleteBroadcastList);

// Send broadcast message
router.post('/:listId/send', authenticate, isAdmin, broadcastController.sendBroadcastMessage);

// Add recipient to broadcast list
router.post('/:listId/recipients', authenticate, isAdmin, broadcastController.addRecipient);

// Remove recipient from broadcast list
router.delete('/:listId/recipients/:userId', authenticate, isAdmin, broadcastController.removeRecipient);

module.exports = router;
