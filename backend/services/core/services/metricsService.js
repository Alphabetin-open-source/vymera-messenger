const promClient = require('prom-client');

/**
 * Prometheus Metrics Service
 * Provides application metrics for monitoring with Prometheus/Grafana
 */

// Create a Registry to register the metrics
const register = new promClient.Registry();

// Enable default metrics (CPU, memory, etc.)
promClient.collectDefaultMetrics({ register });

/**
 * HTTP Request Metrics
 */
const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
});

const httpRequestTotal = new promClient.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code']
});

const httpRequestInProgress = new promClient.Gauge({
  name: 'http_requests_in_progress',
  help: 'Number of HTTP requests currently in progress',
  labelNames: ['method', 'route']
});

/**
 * Database Metrics
 */
const dbQueryDuration = new promClient.Histogram({
  name: 'db_query_duration_seconds',
  help: 'Duration of database queries in seconds',
  labelNames: ['operation', 'table'],
  buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1]
});

const dbQueryTotal = new promClient.Counter({
  name: 'db_queries_total',
  help: 'Total number of database queries',
  labelNames: ['operation', 'table', 'status']
});

const dbConnectionsActive = new promClient.Gauge({
  name: 'db_connections_active',
  help: 'Number of active database connections'
});

const dbConnectionsIdle = new promClient.Gauge({
  name: 'db_connections_idle',
  help: 'Number of idle database connections'
});

/**
 * Socket.io Metrics
 */
const socketConnections = new promClient.Gauge({
  name: 'socket_connections_total',
  help: 'Total number of active socket connections'
});

const socketMessagesTotal = new promClient.Counter({
  name: 'socket_messages_total',
  help: 'Total number of socket messages',
  labelNames: ['event']
});

const socketErrorsTotal = new promClient.Counter({
  name: 'socket_errors_total',
  help: 'Total number of socket errors',
  labelNames: ['error_type']
});

/**
 * Business Metrics
 */
const activeUsers = new promClient.Gauge({
  name: 'active_users_total',
  help: 'Total number of active users'
});

const messagesTotal = new promClient.Counter({
  name: 'messages_total',
  help: 'Total number of messages sent',
  labelNames: ['type']
});

const groupsTotal = new promClient.Gauge({
  name: 'groups_total',
  help: 'Total number of groups'
});

const apiCallsTotal = new promClient.Counter({
  name: 'api_calls_total',
  help: 'Total number of API calls',
  labelNames: ['endpoint', 'status']
});

/**
 * Error Metrics
 */
const errorsTotal = new promClient.Counter({
  name: 'errors_total',
  help: 'Total number of errors',
  labelNames: ['type', 'severity']
});

/**
 * Performance Metrics
 */
const memoryUsage = new promClient.Gauge({
  name: 'memory_usage_bytes',
  help: 'Memory usage in bytes'
});

const cpuUsage = new promClient.Gauge({
  name: 'cpu_usage_percent',
  help: 'CPU usage percentage'
});

const diskUsage = new promClient.Gauge({
  name: 'disk_usage_bytes',
  help: 'Disk usage in bytes',
  labelNames: ['mount_point']
});

// Register all metrics
register.registerMetric(httpRequestDuration);
register.registerMetric(httpRequestTotal);
register.registerMetric(httpRequestInProgress);
register.registerMetric(dbQueryDuration);
register.registerMetric(dbQueryTotal);
register.registerMetric(dbConnectionsActive);
register.registerMetric(dbConnectionsIdle);
register.registerMetric(socketConnections);
register.registerMetric(socketMessagesTotal);
register.registerMetric(socketErrorsTotal);
register.registerMetric(activeUsers);
register.registerMetric(messagesTotal);
register.registerMetric(groupsTotal);
register.registerMetric(apiCallsTotal);
register.registerMetric(errorsTotal);
register.registerMetric(memoryUsage);
register.registerMetric(cpuUsage);
register.registerMetric(diskUsage);

/**
 * Middleware to track HTTP requests
 */
const httpRequestMetricsMiddleware = (req, res, next) => {
  const start = Date.now();
  
  httpRequestInProgress.inc({
    method: req.method,
    route: req.route?.path || req.path
  });
  
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    const route = req.route?.path || req.path;
    
    httpRequestDuration.observe({
      method: req.method,
      route: route,
      status_code: res.statusCode
    }, duration);
    
    httpRequestTotal.inc({
      method: req.method,
      route: route,
      status_code: res.statusCode
    });
    
    httpRequestInProgress.dec({
      method: req.method,
      route: route
    });
  });
  
  next();
};

/**
 * Track database query
 */
function trackDbQuery(operation, table, status, duration) {
  dbQueryDuration.observe({
    operation,
    table
  }, duration);
  
  dbQueryTotal.inc({
    operation,
    table,
    status
  });
}

/**
 * Update database connection metrics
 */
function updateDbConnectionMetrics(active, idle) {
  dbConnectionsActive.set(active);
  dbConnectionsIdle.set(idle);
}

/**
 * Track socket connection
 */
function trackSocketConnection(delta) {
  socketConnections.inc(delta);
}

/**
 * Track socket message
 */
function trackSocketMessage(event) {
  socketMessagesTotal.inc({ event });
}

/**
 * Track socket error
 */
function trackSocketError(errorType) {
  socketErrorsTotal.inc({ error_type: errorType });
}

/**
 * Update active users
 */
function updateActiveUsers(count) {
  activeUsers.set(count);
}

/**
 * Track message
 */
function trackMessage(type) {
  messagesTotal.inc({ type });
}

/**
 * Update groups count
 */
function updateGroupsCount(count) {
  groupsTotal.set(count);
}

/**
 * Track API call
 */
function trackApiCall(endpoint, status) {
  apiCallsTotal.inc({ endpoint, status });
}

/**
 * Track error
 */
function trackError(type, severity) {
  errorsTotal.inc({ type, severity });
}

/**
 * Update system metrics
 */
function updateSystemMetrics() {
  const used = process.memoryUsage();
  memoryUsage.set(used.heapUsed);
  
  // CPU usage (approximate)
  const cpuUsage = process.cpuUsage();
  systemCpuUsage.set(cpuUsage.user / 1000000); // Convert to percentage
  
  // Disk usage would need to be implemented with fs module
}

// Update system metrics every 5 seconds
// setInterval(updateSystemMetrics, 5000); // Temporarily disabled for local testing

/**
 * Get metrics for Prometheus
 */
function getMetrics() {
  return register.metrics();
}

/**
 * Reset all metrics
 */
function resetMetrics() {
  register.resetMetrics();
}

module.exports = {
  register,
  httpRequestDuration,
  httpRequestTotal,
  httpRequestInProgress,
  dbQueryDuration,
  dbQueryTotal,
  dbConnectionsActive,
  dbConnectionsIdle,
  socketConnections,
  socketMessagesTotal,
  socketErrorsTotal,
  activeUsers,
  messagesTotal,
  groupsTotal,
  apiCallsTotal,
  errorsTotal,
  memoryUsage,
  cpuUsage,
  diskUsage,
  httpRequestMetricsMiddleware,
  trackDbQuery,
  updateDbConnectionMetrics,
  trackSocketConnection,
  trackSocketMessage,
  trackSocketError,
  updateActiveUsers,
  trackMessage,
  updateGroupsCount,
  trackApiCall,
  trackError,
  updateSystemMetrics,
  getMetrics,
  resetMetrics
};
