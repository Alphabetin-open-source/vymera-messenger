const express = require('express');
const router = express.Router();
const { authenticate } = require('../../../shared/middleware/auth');
const statusController = require('../controllers/statusController');

router.get('/', authenticate, statusController.list);
router.get('/songs', authenticate, statusController.listSongs);
router.post('/', authenticate, statusController.create);
router.post('/:id/view', authenticate, statusController.view);
router.post('/:id/tag', authenticate, statusController.tag);
router.post('/:id/react', authenticate, statusController.react);
router.get('/:id/reactions', authenticate, statusController.listReactions);
router.get('/:id/viewers', authenticate, statusController.viewers);
router.delete('/:id', authenticate, statusController.remove);

module.exports = router;
