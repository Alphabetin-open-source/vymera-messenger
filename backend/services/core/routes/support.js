const express = require('express');
const router = express.Router();
const supportController = require('../controllers/supportController');
const { authenticate } = require('../../../shared/middleware/auth');

router.get('/tickets', authenticate, supportController.mine);
router.post('/tickets', authenticate, supportController.create);
router.get('/tickets/:id', authenticate, supportController.one);

module.exports = router;
