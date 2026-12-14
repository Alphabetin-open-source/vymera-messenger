const jwt = require('jsonwebtoken');
const pool = require('../db/connection');
const { getJwtSecret } = require('../lib/helpers');

exports.authenticate = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ success: false, message: 'No token provided' });
    }

    const decoded = jwt.verify(token, getJwtSecret());
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [decoded.id]);
    const user = users[0];

    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    if (user.isBlocked || user.isSuspended) {
      return res.status(403).json({ success: false, message: 'Account is blocked or suspended' });
    }

    const epoch = Number(user.tokenEpoch || 0);
    if (epoch > 0 && Number(decoded.epoch || 0) !== epoch) {
      return res.status(401).json({
        success: false,
        message: 'This device was logged out. Verify the code on this phone again.',
      });
    }

    if (decoded.deviceId) {
      const [devices] = await pool.execute(
        'SELECT id FROM devices WHERE userId = ? AND deviceId = ?',
        [user.id, decoded.deviceId]
      );
      if (!devices.length) {
        return res.status(401).json({ success: false, message: 'This device was logged out' });
      }
    }

    req.user = user;
    req.auth = decoded;
    next();
  } catch (error) {
    res.status(401).json({ success: false, message: 'Invalid token' });
  }
};

/** Attach req.user when a valid token is present; never fail the request. */
exports.optionalAuthenticate = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) return next();
    const decoded = jwt.verify(token, getJwtSecret());
    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [decoded.id]);
    if (users[0] && !users[0].isBlocked && !users[0].isSuspended) {
      req.user = users[0];
      req.auth = decoded;
    }
  } catch (e) {}
  next();
};

exports.isAdmin = (req, res, next) => {
  const flag = req.user?.isAdmin;
  const allowed = flag === true || flag === 1 || flag === '1';
  if (!allowed) {
    return res.status(403).json({ success: false, message: 'Admin access required' });
  }
  next();
};

exports.generateToken = (userId, extra = {}, expiresIn) => {
  return jwt.sign({ id: userId, ...extra }, getJwtSecret(), {
    expiresIn: expiresIn || process.env.JWT_EXPIRE || '7d',
  });
};
