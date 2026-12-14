const metricsService = require('../services/metricsService');

/**
 * Metrics Controller
 * Exposes Prometheus metrics endpoint
 */

/**
 * Get Prometheus metrics
 */
const getMetrics = async (req, res) => {
  try {
    res.set('Content-Type', metricsService.register.contentType);
    res.end(await metricsService.getMetrics());
  } catch (error) {
    console.error('Error getting metrics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get metrics'
    });
  }
};

/**
 * Reset metrics (for testing)
 */
const resetMetrics = async (req, res) => {
  try {
    metricsService.resetMetrics();
    
    res.json({
      success: true,
      message: 'Metrics reset successfully'
    });
  } catch (error) {
    console.error('Error resetting metrics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to reset metrics'
    });
  }
};

module.exports = {
  getMetrics,
  resetMetrics
};
