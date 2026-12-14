const { v4: uuidv4 } = require('uuid');
const db = require('../db/connection');

/**
 * Comprehensive Audit Logging Middleware
 * Logs all user actions for security, compliance, and debugging
 */
const auditLogger = (options = {}) => {
  return async (req, res, next) => {
    const startTime = Date.now();
    
    // Store original res.json to intercept response
    const originalJson = res.json;
    
    res.json = function(data) {
      res.responseBody = data;
      return originalJson.call(this, data);
    };
    
    // Log after response is sent
    res.on('finish', async () => {
      try {
        const userId = req.user?.id || req.userId || null;
        const action = determineAction(req);
        const resourceType = determineResourceType(req);
        const resourceId = determineResourceId(req);
        
        const severity = determineSeverity(res.statusCode, req.method);
        const category = determineCategory(req);
        const tags = determineTags(req, res);
        
        const metadata = {
          method: req.method,
          path: req.path,
          query: req.query,
          statusCode: res.statusCode,
          responseTime: Date.now() - startTime,
          userAgent: req.get('user-agent'),
          ipAddress: req.ip || req.connection.remoteAddress,
          location: req.get('cf-ipcountry') || null, // Cloudflare country if available
          requestBody: sanitizeRequestBody(req.body),
          responseBody: sanitizeResponseBody(res.responseBody)
        };
        
        // Only log certain actions based on configuration
        if (shouldLog(action, options)) {
          await logAuditEntry({
            userId,
            action,
            resourceType,
            resourceId,
            details: generateDetails(req, res),
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            location: metadata.location,
            severity,
            category,
            tags: JSON.stringify(tags),
            metadata: JSON.stringify(metadata)
          });
        }
      } catch (error) {
        console.error('Audit logging error:', error);
        // Don't block the request if logging fails
      }
    });
    
    next();
  };
};

/**
 * Determine the action being performed based on request
 */
function determineAction(req) {
  const { method, path } = req;
  const resource = path.split('/')[1] || 'unknown';
  
  const actionMap = {
    'GET': `read_${resource}`,
    'POST': `create_${resource}`,
    'PUT': `update_${resource}`,
    'PATCH': `update_${resource}`,
    'DELETE': `delete_${resource}`
  };
  
  return actionMap[method] || `${method.toLowerCase()}_${resource}`;
}

/**
 * Determine the resource type from request path
 */
function determineResourceType(req) {
  const pathParts = req.path.split('/').filter(Boolean);
  return pathParts[0] || 'unknown';
}

/**
 * Determine the resource ID from request params
 */
function determineResourceId(req) {
  return req.params?.id || req.params?.userId || req.params?.messageId || null;
}

/**
 * Determine severity based on status code and method
 */
function determineSeverity(statusCode, method) {
  if (statusCode >= 500) return 'critical';
  if (statusCode >= 400) return 'warning';
  if (method === 'DELETE') return 'high';
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') return 'medium';
  return 'info';
}

/**
 * Determine category based on request path
 */
function determineCategory(req) {
  const path = req.path.toLowerCase();
  
  if (path.includes('/auth')) return 'authentication';
  if (path.includes('/user')) return 'user_management';
  if (path.includes('/chat') || path.includes('/message')) return 'messaging';
  if (path.includes('/group')) return 'group_management';
  if (path.includes('/channel')) return 'channel_management';
  if (path.includes('/call')) return 'communication';
  if (path.includes('/media')) return 'media';
  if (path.includes('/business')) return 'business';
  if (path.includes('/api')) return 'api_platform';
  if (path.includes('/admin')) return 'administration';
  if (path.includes('/tenant')) return 'tenant_management';
  if (path.includes('/consent') || path.includes('/compliance')) return 'compliance';
  
  return 'general';
}

/**
 * Determine tags for the audit entry
 */
function determineTags(req, res) {
  const tags = [];
  
  if (req.user?.isAdmin) tags.push('admin');
  if (req.user?.isSuspended) tags.push('suspended');
  if (req.path.includes('/admin')) tags.push('admin_action');
  if (res.statusCode >= 400) tags.push('error');
  if (res.statusCode >= 500) tags.push('critical');
  if (req.method === 'DELETE') tags.push('destructive');
  
  return tags;
}

/**
 * Generate human-readable details
 */
function generateDetails(req, res) {
  const details = {
    method: req.method,
    path: req.path,
    statusCode: res.statusCode,
    user: req.user?.username || req.user?.email || 'anonymous'
  };
  
  if (req.params.id) details.resourceId = req.params.id;
  if (req.query) details.query = Object.keys(req.query);
  
  return JSON.stringify(details);
}

/**
 * Sanitize request body to remove sensitive data
 */
function sanitizeRequestBody(body) {
  if (!body) return null;
  
  const sanitized = { ...body };
  const sensitiveFields = ['password', 'otpCode', 'securityPin', 'token', 'apiKey', 'secret', 'privateKey'];
  
  sensitiveFields.forEach(field => {
    if (sanitized[field]) {
      sanitized[field] = '[REDACTED]';
    }
  });
  
  return sanitized;
}

/**
 * Sanitize response body to remove sensitive data
 */
function sanitizeResponseBody(body) {
  if (!body) return null;
  
  const sanitized = { ...body };
  const sensitiveFields = ['token', 'accessToken', 'refreshToken', 'apiKey', 'secret', 'privateKey', 'sessionKey'];
  
  sensitiveFields.forEach(field => {
    if (sanitized[field]) {
      sanitized[field] = '[REDACTED]';
    }
  });
  
  return sanitized;
}

/**
 * Determine if action should be logged based on configuration
 */
function shouldLog(action, options) {
  const { excludeActions = [], includeActions = [], logAll = true } = options;
  
  if (includeActions.length > 0) {
    return includeActions.some(pattern => action.includes(pattern));
  }
  
  if (excludeActions.length > 0) {
    return !excludeActions.some(pattern => action.includes(pattern));
  }
  
  return logAll;
}

/**
 * Insert audit log entry into database
 */
async function logAuditEntry(data) {
  const connection = await db.getConnection();
  
  try {
    const query = `
      INSERT INTO comprehensive_audit_logs 
      (id, userId, action, resourceType, resourceId, details, ipAddress, userAgent, location, severity, category, tags, metadata, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
    `;
    
    await connection.execute(query, [
      uuidv4(),
      data.userId,
      data.action,
      data.resourceType,
      data.resourceId,
      data.details,
      data.ipAddress,
      data.userAgent,
      data.location,
      data.severity,
      data.category,
      data.tags,
      data.metadata
    ]);
  } catch (error) {
    console.error('Failed to insert audit log:', error);
  } finally {
    connection.release();
  }
}

/**
 * Manual audit logging function for custom events
 */
async function logManualAudit(data) {
  return logAuditEntry({
    userId: data.userId,
    action: data.action,
    resourceType: data.resourceType || 'manual',
    resourceId: data.resourceId,
    details: data.details || JSON.stringify(data),
    ipAddress: data.ipAddress,
    userAgent: data.userAgent,
    location: data.location,
    severity: data.severity || 'info',
    category: data.category || 'manual',
    tags: JSON.stringify(data.tags || []),
    metadata: JSON.stringify(data.metadata || {})
  });
}

module.exports = auditLogger;
module.exports.logManualAudit = logManualAudit;
