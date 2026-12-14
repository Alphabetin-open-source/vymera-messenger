const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

// SMS send limiter. Kept tight so a client cannot burn the SMS quota.
exports.otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { success: false, message: 'Too many OTP requests, please try again later' },
});

// Verify is separate from send. A shared 5-request cap was locking people
// out after a couple of typos, before the per-number attempt counter.
exports.otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { success: false, message: 'Too many OTP attempts, please try again later' },
});

// Login rate limiter
exports.loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 login attempts per 15 minutes
  message: { success: false, message: 'Too many login attempts, please try again later' }
});

// General API limiter.
// The chat list polls every 15s, so 100 requests / 15 min per IP was
// enough to lock out a normal session (and everyone behind the same NAT).
// Bucket by auth token when present, and allow a chat-sized budget.
exports.apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later' },
  keyGenerator: (req) => {
    const auth = req.headers.authorization;
    if (auth) {
      return `u:${crypto.createHash('sha256').update(auth).digest('hex').slice(0, 32)}`;
    }
    return `ip:${req.ip}`;
  },
});
