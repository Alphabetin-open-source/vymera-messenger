const express = require('express');
const router = express.Router();
const metricsController = require('../controllers/metricsController');

/**
 * Prometheus Metrics Routes
 */

// Get Prometheus metrics (for Prometheus scraping)
router.get('/metrics', metricsController.getMetrics);

// Reset metrics (for testing - should be protected in production)
router.post('/reset', metricsController.resetMetrics);

module.exports = router;
