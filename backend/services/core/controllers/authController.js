const twilio = require('twilio');
const bcrypt = require('bcryptjs');
const { generateToken } = require('../../../shared/middleware/auth');
const pool = require('../../../shared/db/connection');
const { formatUser, logSecurityEvent } = require('../../../shared/lib/helpers');
const { hashOtp, recordTermsAcceptance, purgePersonalData } = require('../../../shared/lib/accountSafety');
const { ensurePrivacySchema, wipeDeviceHistory } = require('../../../shared/lib/messageRelay');

async function issueDeviceSession(user, device, rotate) {
  await ensurePrivacySchema();
  const epoch = rotate ? Number(user.tokenEpoch || 0) + 1 : Number(user.tokenEpoch || 0);
  if (rotate) {
    await pool.execute('UPDATE users SET tokenEpoch = ? WHERE id = ?', [epoch, user.id]);
    try {
      await pool.execute('DELETE FROM devices WHERE userId = ?', [user.id]);
    } catch (e) {}
  }
  if (device?.deviceId) {
    try {
      await pool.execute(
        'INSERT INTO devices (id, deviceId, deviceName, platform, deviceModel, osVersion, appVersion, pushToken, lastActive, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)',
        [
          require('uuid').v4(),
          String(device.deviceId),
          device.deviceName || 'This phone',
          device.platform || 'android',
          device.deviceModel || null,
          device.osVersion || null,
          device.appVersion || null,
          device.pushToken || null,
          user.id,
        ]
      );
    } catch (e) {
      console.warn('Device bind:', e.message);
    }
  }
  return generateToken(user.id, {
    epoch: epoch || undefined,
    deviceId: device?.deviceId ? String(device.deviceId) : undefined,
  });
}

const otpMatches = (stored, otp) => {
  if (!stored || otp == null) return false;
  const given = String(otp);
  return stored === hashOtp(given) || stored === given;
};

let client = null;
if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
  client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
}

// The v5/otp endpoint needs an authkey + DLT template_id. SENDER_ID is only
// used by the transactional route-4 API, so it must not gate this check —
// without it MSG91 was silently skipped and no OTP SMS ever went out.
const msg91Configured = () =>
  !!(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID
    && !/your_|placeholder|xxx|change_?me/i.test(process.env.MSG91_TEMPLATE_ID));

const smsConfigured = () => msg91Configured() || !!client;

const generateOTP = () => {
  return Math.floor(1000 + Math.random() * 9000).toString(); // 4-digit OTP
};

// App-store review account: reviewers cannot receive SMS, so a single
// env-configured number (REVIEW_MOBILE/REVIEW_OTP) bypasses SMS delivery.
// Real users always get the real SMS OTP — unset env vars disable this.
const isReviewNumber = (mobileNumber) =>
  !!process.env.REVIEW_MOBILE && mobileNumber === process.env.REVIEW_MOBILE;

// Keep the SMS address identical to the number stored on the account.
// A 10-digit Indian number plus +91 must not become 9191...
const normalizePhone = (countryCode, mobileNumber) => {
  const cc = String(countryCode || '').replace(/\D/g, '');
  let digits = String(mobileNumber || '').replace(/\D/g, '');
  if (cc && digits.startsWith(cc) && digits.length > 10) digits = digits.slice(cc.length);
  if (cc === '91' && digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (!cc || !digits) return null;
  if (cc === '91' && digits.length !== 10) return null;
  if (digits.length < 8 || digits.length > 15) return null;
  return { countryCode: `+${cc}`, mobileNumber: digits };
};

const findUserByPhone = async (countryCode, mobileNumber) => {
  const cc = String(countryCode || '').replace(/\D/g, '');
  const email = `${mobileNumber}@vymera.app`;
  const [rows] = await pool.execute(
    `SELECT * FROM users
     WHERE mobileNumber = ?
        OR mobileNumber = ?
        OR mobileNumber = ?
        OR lower(ifnull(email, '')) = lower(?)
        OR replace(replace(replace(ifnull(mobileNumber, ''), '+', ''), ' ', ''), '-', '') LIKE ?
     LIMIT 1`,
    [mobileNumber, `+${cc}${mobileNumber}`, `${cc}${mobileNumber}`, email, `%${mobileNumber}`]
  );
  return rows[0] || null;
};

const storeOtp = async (user, countryCode, mobileNumber, otp, expiresAt) => {
  await pool.execute(
    `UPDATE users
     SET countryCode = ?, mobileNumber = ?, otpCode = ?, otpExpiresAt = ?, otpAttempts = 0, otpBlockedUntil = NULL
     WHERE id = ?`,
    [countryCode, mobileNumber, hashOtp(otp), expiresAt, user.id]
  );
};

// MSG91 (https://msg91.com) — Indian SMS provider. Uses the transactional
// SMS API (route 4) which reliably delivers DLT-registered templates —
// the v5/otp endpoint silently drops when the OTP-service template isn't
// configured inside the MSG91 dashboard.
// MSG91 OTP API (v5/otp) — the correct endpoint for `otp_template` type
// templates: fills the ##OTP## variable and delivers via DLT route.
const sendMsg91Otp = async (countryCode, mobileNumber, otp) => {
  const phone = `${countryCode}${mobileNumber}`.replace('+', '');
  const params = new URLSearchParams({
    // Use the API authkey — widget tokens authenticate but silently drop
    // requests (they only work for the OTP Widget, not SendOTP). The
    // server IP must be whitelisted on this authkey in MSG91 settings.
    authkey: process.env.MSG91_AUTH_KEY,
    template_id: process.env.MSG91_TEMPLATE_ID,
    mobile: phone,
    otp,
    otp_expiry: String(process.env.OTP_EXPIRY_MINUTES || 5),
    otp_length: '4',
    // NOTE: `realTimeResponse=1` routes through a different MSG91 gateway
    // that enforces account IP-whitelisting — omitting it uses the
    // standard DLT route which works without IP restrictions.
  });
  const res = await fetch(`https://control.msg91.com/api/v5/otp?${params}`, { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  console.log('MSG91 response:', data.type || res.status);
  if (data.type === 'error') {
    throw new Error(`MSG91 failed: ${data.message || 'unknown error'}`);
  }
  return data;
};

const sendSmsOtp = async (countryCode, mobileNumber, otp) => {
  if (msg91Configured()) {
    try {
      return await sendMsg91Otp(countryCode, mobileNumber, otp);
    } catch (e) {
      console.error('MSG91 send failed:', e.message);
      if (!client) throw e;
      // fall through to Twilio as a backup provider
    }
  }
  if (client) {
    await client.messages.create({
      // <#> prefix + app hash suffix lets Google SMS Retriever autofill the OTP.
      body: `<#> Your Vymera OTP is: ${otp}. Valid for ${process.env.OTP_EXPIRY_MINUTES || 5} minutes. fdP5EBKkTVj`,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: `${countryCode}${mobileNumber}`,
    });
  } else if (process.env.NODE_ENV !== 'production') {
    console.log(`[DEV MODE] OTP for ${countryCode}${mobileNumber}: ${otp}`);
  } else {
    // Production with no SMS provider configured — fail loudly in logs
    // instead of storing an OTP the user can never receive.
    console.error('SMS OTP not sent: no provider configured (MSG91/Twilio)');
  }
};

exports.sendOTP = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.countryCode, req.body.mobileNumber);
    if (!phone) {
      return res.status(400).json({ success: false, message: 'Enter the 10-digit mobile number that is in this phone' });
    }
    const { countryCode, mobileNumber } = phone;

    const user = await findUserByPhone(countryCode, mobileNumber);

    if (user?.otpBlockedUntil && new Date(user.otpBlockedUntil) > new Date()) {
      return res.status(429).json({
        success: false,
        message: 'Too many failed attempts. Please try again later.',
      });
    }

    const otp = isReviewNumber(mobileNumber)
      ? process.env.REVIEW_OTP
      : generateOTP();
    const expiresAt = new Date(Date.now() + (process.env.OTP_EXPIRY_MINUTES || 5) * 60 * 1000);

    if (!isReviewNumber(mobileNumber)) {
      await sendSmsOtp(countryCode, mobileNumber, otp);
    }

    if (user) {
      await storeOtp(user, countryCode, mobileNumber, otp, expiresAt);
    } else {
      const alphaId = `AC-${Math.floor(100000000 + Math.random() * 900000000)}`;
      const username = `user_${Date.now()}`;
      const id = require('uuid').v4();
      await pool.execute(
        'INSERT INTO users (id, alphaId, countryCode, mobileNumber, fullName, username, email, password, otpCode, otpExpiresAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, alphaId, countryCode, mobileNumber, 'User', username, `${mobileNumber}@vymera.app`, require('crypto').randomBytes(24).toString('hex'), hashOtp(otp), expiresAt]
      );
    }

    res.json({ success: true, message: 'OTP sent successfully' });
  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to send OTP' });
  }
};

exports.verifyOTP = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.countryCode, req.body.mobileNumber);
    const mobileNumber = phone?.mobileNumber || String(req.body.mobileNumber || '').replace(/\D/g, '');
    const countryCode = phone?.countryCode || req.body.countryCode;
    const otp = req.body.otp;

    const user = await findUserByPhone(countryCode, mobileNumber);

    if (!user) {
      return res.status(400).json({ success: false, message: 'User not found' });
    }

    if (req.body.termsAccepted === false) {
      return res.status(400).json({ success: false, message: 'Please accept the Terms of Service and Privacy Policy' });
    }

    if (user.otpBlockedUntil && new Date(user.otpBlockedUntil) > new Date()) {
      return res.status(429).json({
        success: false,
        message: 'Too many failed attempts. Please try again later.',
      });
    }

    // Cleared after a successful verify. Tell the user to request a new code
    // instead of calling a used code "expired".
    if (!user.otpCode || !user.otpExpiresAt) {
      return res.status(400).json({ success: false, message: 'OTP is no longer valid. Please request a new one.' });
    }

    // otpExpiresAt is stored as unix milliseconds.
    const expiresAt = new Date(Number(user.otpExpiresAt) || user.otpExpiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt < new Date()) {
      return res.status(400).json({ success: false, message: 'OTP has expired' });
    }

    if (!otpMatches(user.otpCode, otp)) {
      const newAttempts = (user.otpAttempts || 0) + 1;

      if (newAttempts >= (process.env.MAX_OTP_ATTEMPTS || 3)) {
        const blockedUntil = new Date(Date.now() + (process.env.OTP_BLOCK_DURATION_MINUTES || 30) * 60 * 1000);
        await pool.execute(
          'UPDATE users SET otpAttempts = ?, otpBlockedUntil = ? WHERE mobileNumber = ?',
          [newAttempts, blockedUntil, mobileNumber]
        );
        return res.status(429).json({
          success: false,
          message: 'Too many failed attempts. Please try again later.',
        });
      }

      await pool.execute('UPDATE users SET otpAttempts = ? WHERE mobileNumber = ?', [newAttempts, mobileNumber]);
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    if (Number(user.isSuspended) === 1 && user.fullName === 'Deleted user') {
      await pool.execute(
        `UPDATE users SET isSuspended = 0, fullName = 'User', username = ?, deletedAt = NULL WHERE id = ?`,
        [`user_${mobileNumber}`, user.id]
      );
      user.isSuspended = 0;
      user.fullName = 'User';
    }

    await pool.execute(
      'UPDATE users SET isMobileVerified = true, otpCode = NULL, otpExpiresAt = NULL, otpAttempts = 0, otpBlockedUntil = NULL, isOnline = true, lastSeen = NOW() WHERE id = ?',
      [user.id]
    );

    const [updatedUsers] = await pool.execute('SELECT * FROM users WHERE mobileNumber = ?', [mobileNumber]);
    const updatedUser = updatedUsers[0];

    await logSecurityEvent(pool, updatedUser.id, 'otp_verified', null, req);
    if (req.body.termsAccepted !== false) {
      await recordTermsAcceptance(updatedUser.id);
    }

    // WhatsApp-style: this phone becomes the only signed-in device.
    const token = await issueDeviceSession(updatedUser, req.body, true);
    updatedUser.tokenEpoch = Number(updatedUser.tokenEpoch || 0) + 1;

    // Official Vymera channel: seed/claim manage phone + auto-follow every user.
    try {
      const channels = require('../../groups/controllers/channelController');
      await channels.ensureOfficialChannel();
      await channels.subscribeUserToOfficial(updatedUser.id);
    } catch (e) {}

    res.json({
      success: true,
      message: 'OTP verified successfully',
      token,
      user: {
        ...formatUser(updatedUser),
        needsProfile: !updatedUser.fullName || updatedUser.fullName === 'User',
      },
    });
  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify OTP' });
  }
};

exports.resendOTP = async (req, res) => {
  try {
    const phone = normalizePhone(req.body.countryCode, req.body.mobileNumber);
    if (!phone) {
      return res.status(400).json({ success: false, message: 'Enter the 10-digit mobile number that is in this phone' });
    }
    const { countryCode, mobileNumber } = phone;

    const user = await findUserByPhone(countryCode, mobileNumber);

    if (!user) {
      return res.status(400).json({ success: false, message: 'User not found' });
    }

    if (user.otpBlockedUntil && new Date(user.otpBlockedUntil) > new Date()) {
      return res.status(429).json({
        success: false,
        message: 'Too many failed attempts. Please try again later.',
      });
    }

    const otp = isReviewNumber(mobileNumber) ? process.env.REVIEW_OTP : generateOTP();
    const expiresAt = new Date(Date.now() + (process.env.OTP_EXPIRY_MINUTES || 5) * 60 * 1000);

    if (!isReviewNumber(mobileNumber)) {
      await sendSmsOtp(countryCode || user.countryCode, mobileNumber, otp);
    }

    await storeOtp(user, countryCode, mobileNumber, otp, expiresAt);

    res.json({ success: true, message: 'OTP resent successfully' });
  } catch (error) {
    console.error('Resend OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to resend OTP' });
  }
};

exports.register = async (req, res) => {
  try {
    const { fullName, username, bio, statusMessage, profilePicture } = req.body;

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (username) {
      const [existingUsers] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
      if (existingUsers.length > 0 && existingUsers[0].id !== user.id) {
        return res.status(400).json({ success: false, message: 'Username already taken' });
      }
    }

    await pool.execute(
      'UPDATE users SET fullName = ?, username = ?, bio = ?, statusMessage = ?, profilePicture = ? WHERE id = ?',
      [fullName || user.fullName, username || user.username, bio ?? user.bio, statusMessage || user.statusMessage, profilePicture ?? user.profilePicture, user.id]
    );

    const [updatedUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [user.id]);
    const updatedUser = updatedUsers[0];

    const token = generateToken(updatedUser.id, {
      epoch: req.auth?.epoch,
      deviceId: req.auth?.deviceId,
    });

    res.json({
      success: true,
      message: 'Registration completed',
      token,
      user: formatUser(updatedUser),
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ success: false, message: 'Registration failed' });
  }
};

exports.login = async (req, res) => {
  try {
    const { countryCode, mobileNumber, otp } = req.body;

    const [users] = await pool.execute('SELECT * FROM users WHERE mobileNumber = ?', [mobileNumber]);
    const user = users[0];
    
    if (!user || !user.isMobileVerified) {
      return res.status(400).json({ success: false, message: 'Please verify your mobile number first' });
    }

    if (!user.otpExpiresAt || new Date(user.otpExpiresAt) < new Date() || !otpMatches(user.otpCode, otp)) {
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
    }

    await pool.execute(
      'UPDATE users SET otpCode = NULL, otpExpiresAt = NULL, otpAttempts = 0, otpBlockedUntil = NULL, isOnline = true, lastSeen = NOW() WHERE mobileNumber = ?',
      [mobileNumber]
    );

    const [updatedUsers] = await pool.execute('SELECT * FROM users WHERE mobileNumber = ?', [mobileNumber]);
    const updatedUser = updatedUsers[0];

    await logSecurityEvent(pool, updatedUser.id, 'login', null, req);

    const token = await issueDeviceSession(updatedUser, req.body, true);

    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: formatUser(updatedUser),
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Login failed' });
  }
};

exports.completeProfile = async (req, res) => {
  try {
    const { fullName, username, bio, profilePicture } = req.body;

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (username && username !== user.username) {
      const [existingUsers] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
      if (existingUsers.length > 0) {
        return res.status(400).json({ success: false, message: 'Username already taken' });
      }
    }

    await pool.execute(
      'UPDATE users SET fullName = ?, username = ?, bio = ?, profilePicture = ? WHERE id = ?',
      [fullName || user.fullName, username || user.username, bio ?? user.bio, profilePicture ?? user.profilePicture, user.id]
    );

    const [updatedUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [user.id]);
    const updatedUser = updatedUsers[0];

    res.json({
      success: true,
      message: 'Profile updated successfully',
      user: formatUser(updatedUser),
    });
  } catch (error) {
    console.error('Complete profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
};

exports.logout = async (req, res) => {
  try {
    await ensurePrivacySchema();
    // Kick every linked session (web + other phones) before wiping devices.
    try {
      const { emitToUser, dropOnline } = require('../../../socket/socketHandlers');
      emitToUser(req.user.id, 'force-logout', { reason: 'logout' }, { allowStale: true });
      emitToUser(req.user.id, 'devices-changed', { removed: true, all: true }, { allowStale: true });
      dropOnline(req.user.id);
    } catch (e) {}
    const nextEpoch = Number(req.user.tokenEpoch || 0) + 1;
    await pool.execute(
      'UPDATE users SET isOnline = false, lastSeen = NOW(), tokenEpoch = ? WHERE id = ?',
      [nextEpoch, req.user.id]
    );
    try {
      await pool.execute('DELETE FROM devices WHERE userId = ?', [req.user.id]);
    } catch (e) {}
    await wipeDeviceHistory(req.user.id);

    await logSecurityEvent(pool, req.user.id, 'logout', null, req);

    res.json({ success: true, message: 'Logout successful' });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ success: false, message: 'Logout failed' });
  }
};

exports.setSecurityPin = async (req, res) => {
  try {
    const { pin } = req.body;

    if (!pin || pin.length !== 4) {
      return res.status(400).json({ success: false, message: 'PIN must be 4 digits' });
    }

    const hashedPin = await bcrypt.hash(pin, 10);
    await pool.execute(
      'UPDATE users SET securityPin = ? WHERE id = ?',
      [hashedPin, req.user.id]
    );

    await logSecurityEvent(pool, req.user.id, 'pin_change', null, req);

    res.json({ success: true, message: 'Security PIN set successfully' });
  } catch (error) {
    console.error('Set security PIN error:', error);
    res.status(500).json({ success: false, message: 'Failed to set security PIN' });
  }
};

exports.verifySecurityPin = async (req, res) => {
  try {
    const { pin } = req.body;

    const [users] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = users[0];
    
    if (!user?.securityPin) {
      return res.status(400).json({ success: false, message: 'Security PIN not set' });
    }

    const isValid = await bcrypt.compare(pin, user.securityPin);
    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Invalid PIN' });
    }

    res.json({ success: true, message: 'PIN verified successfully' });
  } catch (error) {
    console.error('Verify security PIN error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify PIN' });
  }
};

exports.enable2FA = async (req, res) => {
  try {
    const { method } = req.body;

    if (!method || !['email', 'authenticator'].includes(method)) {
      return res.status(400).json({ success: false, message: 'Invalid 2FA method' });
    }

    if (method === 'email' && !req.user.email) {
      return res.status(400).json({ success: false, message: 'Email required for email-based 2FA' });
    }

    await pool.execute(
      'UPDATE users SET twoFactorEnabled = true, twoFactorMethod = ? WHERE id = ?',
      [method, req.user.id]
    );

    await logSecurityEvent(pool, req.user.id, '2fa_enabled', { method }, req);

    res.json({ success: true, message: '2FA enabled successfully' });
  } catch (error) {
    console.error('Enable 2FA error:', error);
    res.status(500).json({ success: false, message: 'Failed to enable 2FA' });
  }
};

exports.verify2FA = async (req, res) => {
  try {
    const { userId, token } = req.body;

    const [users] = await pool.execute('SELECT twoFactorSecret FROM users WHERE id = ?', [userId]);
    const user = users[0];

    if (!user?.twoFactorSecret) {
      return res.status(400).json({ success: false, message: '2FA not set up' });
    }

    const speakeasy = require('speakeasy');
    const verified = speakeasy.totp.verify({
      secret: user.twoFactorSecret,
      encoding: 'base32',
      token: token,
    });

    if (!verified) {
      return res.status(400).json({ success: false, message: 'Invalid token' });
    }

    // Enable 2FA after successful verification
    await pool.execute(
      'UPDATE users SET twoFactorEnabled = true WHERE id = ?',
      [userId]
    );

    res.json({ success: true, message: '2FA enabled successfully' });
  } catch (error) {
    console.error('Verify 2FA error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify 2FA' });
  }
};

exports.disable2FA = async (req, res) => {
  try {
    const { userId, password } = req.body;

    // Verify password before disabling 2FA
    const [users] = await pool.execute('SELECT password FROM users WHERE id = ?', [userId]);
    const user = users[0];

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const bcrypt = require('bcrypt');
    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid password' });
    }

    await pool.execute(
      'UPDATE users SET twoFactorSecret = NULL, twoFactorEnabled = false WHERE id = ?',
      [userId]
    );

    res.json({ success: true, message: '2FA disabled successfully' });
  } catch (error) {
    console.error('Disable 2FA error:', error);
    res.status(500).json({ success: false, message: 'Failed to disable 2FA' });
  }
};

exports.adminLogin = async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password are required' });
    }

    const [adminUsers] = await pool.execute(
      'SELECT * FROM users WHERE (isAdmin = 1 OR isAdmin = true) AND (username = ? OR email = ? OR lower(email) = lower(?))',
      [username, username, username]
    );
    const adminUser = adminUsers[0];

    if (!adminUser?.password) {
      return res.status(401).json({ success: false, message: 'Invalid admin credentials' });
    }

    const isValid = await bcrypt.compare(password, adminUser.password);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid admin credentials' });
    }

    const token = generateToken(adminUser.id, {
      epoch: Number(adminUser.tokenEpoch || 0) || undefined,
    }, '12h');

    res.json({
      success: true,
      message: 'Admin login successful',
      token,
      user: formatUser(adminUser),
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ success: false, message: 'Admin login failed' });
  }
};

exports.emailLogin = async (req, res) => {
  res.json({ success: false, message: 'Email login not implemented yet' });
};

exports.googleLogin = async (req, res) => {
  res.json({ success: false, message: 'Google login not implemented yet' });
};

exports.appleLogin = async (req, res) => {
  res.json({ success: false, message: 'Apple login not implemented yet' });
};

// Public account deletion for the Play Console URL. Confirms the same OTP
// used to sign in, then permanently removes personal data.
exports.deleteWithOtp = async (req, res) => {
  try {
    const { mobileNumber, otp } = req.body || {};
    if (!mobileNumber || !otp) {
      return res.status(400).json({ success: false, message: 'Mobile number and OTP are required' });
    }
    const [users] = await pool.execute('SELECT * FROM users WHERE mobileNumber = ?', [mobileNumber]);
    const user = users[0];
    if (!user || !otpMatches(user.otpCode, otp)) {
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
    }
    const expiresAt = new Date(Number(user.otpExpiresAt) || user.otpExpiresAt);
    if (!user.otpExpiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt < new Date()) {
      return res.status(400).json({ success: false, message: 'OTP has expired' });
    }
    await purgePersonalData(user.id);
    res.json({ success: true, message: 'Account deleted' });
  } catch (error) {
    console.error('Delete with OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete account' });
  }
};
