const redis = require('redis');
const { RateLimiterRedis, RateLimiterMemory } = require('rate-limiter-flexible');

/**
 * Redis-based Rate Limiting Middleware
 * Provides distributed rate limiting across multiple server instances.
 * Falls back to in-memory rate limiting when Redis is not connected,
 * so the server never crashes if Redis is unavailable.
 */

let redisReady = false;
let redisClient = null;
if (process.env.REDIS_ENABLED === 'true') {
  redisClient = redis.createClient({
    socket: {
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT) || 6379,
      reconnectStrategy: (retries) => (retries > 5 ? false : 500),
    },
    password: process.env.REDIS_PASSWORD || undefined,
    database: Number(process.env.REDIS_DB) || 0,
    disableOfflineQueue: true,
  });

  redisClient.on('error', (err) => {
    redisReady = false;
    console.error('Redis Client Error:', err.message);
  });

  redisClient.on('ready', () => {
    redisReady = true;
    console.log('Redis Client Connected');
  });

  redisClient.connect().catch((err) => {
    redisReady = false;
    console.error('Redis connect failed, using in-memory rate limiting:', err.message);
  });
} else {
  console.log('Redis disabled (REDIS_ENABLED!=true) - using in-memory rate limiting');
}

/**
 * Rate limiter options for different endpoints
 */
const rateLimiterOptions = {
  // General API rate limiter
  general: {
    points: 100, // Number of requests
    duration: 60, // Per 60 seconds
    blockDuration: 60, // Block for 60 seconds if limit exceeded
  },
  
  // Authentication endpoints (stricter)
  auth: {
    points: 5,
    duration: 60,
    blockDuration: 300, // Block for 5 minutes
  },
  
  // Messaging endpoints
  messaging: {
    points: 50,
    duration: 60,
    blockDuration: 60,
  },
  
  // File upload endpoints
  upload: {
    points: 10,
    duration: 60,
    blockDuration: 120,
  },
  
  // API platform endpoints
  api: {
    points: 1000,
    duration: 3600, // Per hour
    blockDuration: 300,
  },
  
  // Admin endpoints
  admin: {
    points: 200,
    duration: 60,
    blockDuration: 60,
  }
};

/**
 * Create rate limiter instance
 */
function createRateLimiter(options) {
  const baseOpts = {
    keyPrefix: 'rate_limit',
    points: options.points,
    duration: options.duration,
    blockDuration: options.blockDuration,
  };
  const memoryLimiter = new RateLimiterMemory(baseOpts);
  const redisLimiter = redisClient
    ? new RateLimiterRedis({
        storeClient: redisClient,
        insuranceLimiter: memoryLimiter,
        ...baseOpts,
      })
    : null;

  // Route each call to Redis only while it is connected; memory otherwise
  return {
    points: options.points,
    consume: (key, points, opts) => {
      const l = redisLimiter && redisReady && redisClient.isReady ? redisLimiter : memoryLimiter;
      return l.consume(key, points, opts);
    },
    get: (key) => {
      const l = redisLimiter && redisReady && redisClient.isReady ? redisLimiter : memoryLimiter;
      return l.get(key);
    },
    delete: (key) => {
      const l = redisLimiter && redisReady && redisClient.isReady ? redisLimiter : memoryLimiter;
      return l.delete(key);
    },
  };
}

/**
 * Rate limiter instances
 */
const limiters = {
  general: createRateLimiter(rateLimiterOptions.general),
  auth: createRateLimiter(rateLimiterOptions.auth),
  messaging: createRateLimiter(rateLimiterOptions.messaging),
  upload: createRateLimiter(rateLimiterOptions.upload),
  api: createRateLimiter(rateLimiterOptions.api),
  admin: createRateLimiter(rateLimiterOptions.admin)
};

/**
 * Rate limiting middleware factory
 * @param {string} type - Type of rate limiter to use (general, auth, messaging, upload, api, admin)
 * @param {object} options - Custom options to override defaults
 */
const rateLimiter = (type = 'general', options = {}) => {
  const limiter = limiters[type] || limiters.general;
  
  return async (req, res, next) => {
    try {
      // Get identifier for rate limiting
      const key = getRateLimitKey(req);
      
      // Consume points
      const result = await limiter.consume(key);
      
      // Add rate limit headers
      res.setHeader('X-RateLimit-Limit', limiter.points);
      res.setHeader('X-RateLimit-Remaining', result.remainingPoints);
      res.setHeader('X-RateLimit-Reset', new Date(Date.now() + result.msBeforeNext).toISOString());
      
      next();
    } catch (rejRes) {
      // Redis unavailable or other store error -> fail open instead of crashing
      if (rejRes instanceof Error || rejRes.msBeforeNext === undefined) {
        console.error('Rate limiter store error (failing open):', rejRes.message || rejRes);
        return next();
      }
      // Rate limit exceeded
      res.setHeader('X-RateLimit-Limit', limiter.points);
      res.setHeader('X-RateLimit-Remaining', 0);
      res.setHeader('X-RateLimit-Reset', new Date(Date.now() + rejRes.msBeforeNext).toISOString());
      res.setHeader('Retry-After', Math.round(rejRes.msBeforeNext / 1000));

      res.status(429).json({
        success: false,
        error: 'Too many requests',
        message: 'Rate limit exceeded. Please try again later.',
        retryAfter: Math.round(rejRes.msBeforeNext / 1000)
      });
    }
  };
};

/**
 * Get rate limit key based on request
 */
function getRateLimitKey(req) {
  // Use user ID if authenticated
  if (req.user?.id) {
    return `user:${req.user.id}`;
  }
  
  // Use API key if present
  if (req.apiKey) {
    return `apikey:${req.apiKey}`;
  }
  
  // Use IP address as fallback
  const ip = req.ip || req.connection.remoteAddress || req.socket.remoteAddress;
  return `ip:${ip}`;
}

/**
 * IP-based rate limiter (for unauthenticated requests)
 */
const ipRateLimiter = (options = {}) => {
  const limiterOptions = {
    points: options.points || 30,
    duration: options.duration || 60,
    blockDuration: options.blockDuration || 60
  };
  
  const limiterOptions2 = {
    keyPrefix: 'ip_rate_limit',
    ...limiterOptions
  };
  const memoryLimiter = new RateLimiterMemory(limiterOptions2);
  const redisLimiter = redisClient
    ? new RateLimiterRedis({ storeClient: redisClient, insuranceLimiter: memoryLimiter, ...limiterOptions2 })
    : null;
  const limiter = {
    points: limiterOptions.points,
    consume: (key) => {
      const l = redisLimiter && redisReady && redisClient.isReady ? redisLimiter : memoryLimiter;
      return l.consume(key);
    },
  };

  return async (req, res, next) => {
    try {
      const ip = req.ip || req.connection.remoteAddress || req.socket.remoteAddress;
      const result = await limiter.consume(ip);
      
      res.setHeader('X-RateLimit-Limit', limiter.points);
      res.setHeader('X-RateLimit-Remaining', result.remainingPoints);
      res.setHeader('X-RateLimit-Reset', new Date(Date.now() + result.msBeforeNext).toISOString());
      
      next();
    } catch (rejRes) {
      if (rejRes instanceof Error || rejRes.msBeforeNext === undefined) {
        console.error('Rate limiter store error (failing open):', rejRes.message || rejRes);
        return next();
      }
      res.setHeader('X-RateLimit-Limit', limiter.points);
      res.setHeader('X-RateLimit-Remaining', 0);
      res.setHeader('X-RateLimit-Reset', new Date(Date.now() + rejRes.msBeforeNext).toISOString());
      res.setHeader('Retry-After', Math.round(rejRes.msBeforeNext / 1000));

      res.status(429).json({
        success: false,
        error: 'Too many requests',
        message: 'Rate limit exceeded. Please try again later.',
        retryAfter: Math.round(rejRes.msBeforeNext / 1000)
      });
    }
  };
};

/**
 * Custom rate limiter with dynamic options
 */
const customRateLimiter = (options) => {
  const limiterOpts = {
    keyPrefix: options.keyPrefix || 'custom_rate_limit',
    points: options.points || 100,
    duration: options.duration || 60,
    blockDuration: options.blockDuration || 60,
  };
  const memoryLimiter = new RateLimiterMemory(limiterOpts);
  const redisLimiter = redisClient
    ? new RateLimiterRedis({ storeClient: redisClient, insuranceLimiter: memoryLimiter, ...limiterOpts })
    : null;
  const limiter = {
    points: limiterOpts.points,
    consume: (key) => {
      const l = redisLimiter && redisReady && redisClient.isReady ? redisLimiter : memoryLimiter;
      return l.consume(key);
    },
  };
  
  return async (req, res, next) => {
    try {
      const key = options.getKey ? options.getKey(req) : getRateLimitKey(req);
      const result = await limiter.consume(key);
      
      res.setHeader('X-RateLimit-Limit', limiter.points);
      res.setHeader('X-RateLimit-Remaining', result.remainingPoints);
      res.setHeader('X-RateLimit-Reset', new Date(Date.now() + result.msBeforeNext).toISOString());
      
      next();
    } catch (rejRes) {
      if (rejRes instanceof Error || rejRes.msBeforeNext === undefined) {
        console.error('Rate limiter store error (failing open):', rejRes.message || rejRes);
        return next();
      }
      res.setHeader('X-RateLimit-Limit', limiter.points);
      res.setHeader('X-RateLimit-Remaining', 0);
      res.setHeader('X-RateLimit-Reset', new Date(Date.now() + rejRes.msBeforeNext).toISOString());
      res.setHeader('Retry-After', Math.round(rejRes.msBeforeNext / 1000));

      res.status(429).json({
        success: false,
        error: 'Too many requests',
        message: options.message || 'Rate limit exceeded. Please try again later.',
        retryAfter: Math.round(rejRes.msBeforeNext / 1000)
      });
    }
  };
};

/**
 * Check rate limit without blocking (for informational purposes)
 */
const checkRateLimit = async (key, type = 'general') => {
  try {
    const limiter = limiters[type] || limiters.general;
    const res = await limiter.get(key);
    
    return {
      remainingPoints: res.remainingPoints,
      msBeforeNext: res.msBeforeNext,
      consumedPoints: res.consumedPoints,
      isExceeded: res.remainingPoints <= 0
    };
  } catch (error) {
    console.error('Error checking rate limit:', error);
    return null;
  }
};

/**
 * Reset rate limit for a specific key
 */
const resetRateLimit = async (key, type = 'general') => {
  try {
    const limiter = limiters[type] || limiters.general;
    await limiter.delete(key);
    return true;
  } catch (error) {
    console.error('Error resetting rate limit:', error);
    return false;
  }
};

/**
 * Close Redis connection
 */
const closeRedisConnection = async () => {
  try {
    if (redisClient && redisClient.isOpen) {
      await redisClient.quit();
    }
    console.log('Redis connection closed');
  } catch (error) {
    console.error('Error closing Redis connection:', error);
  }
};

module.exports = {
  rateLimiter,
  ipRateLimiter,
  customRateLimiter,
  checkRateLimit,
  resetRateLimit,
  closeRedisConnection,
  redisClient
};
