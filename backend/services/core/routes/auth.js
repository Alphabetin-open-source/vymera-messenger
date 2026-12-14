const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../../../shared/middleware/auth');
const { otpLimiter, otpVerifyLimiter, loginLimiter } = require('../../../shared/middleware/rateLimit');

router.post('/send-otp', otpLimiter, authController.sendOTP);
router.post('/verify-otp', otpVerifyLimiter, authController.verifyOTP);
router.post('/resend-otp', otpLimiter, authController.resendOTP);

router.post('/register', authenticate, authController.register);

router.post('/login', loginLimiter, authController.login);
router.post('/admin-login', loginLimiter, authController.adminLogin);
router.post('/login/email', authController.emailLogin);
router.post('/login/google', authController.googleLogin);
router.post('/login/apple', authController.appleLogin);

router.post('/complete-profile', authenticate, authController.completeProfile);

// 2FA routes
router.post('/2fa/enable', authenticate, authController.enable2FA);
router.post('/2fa/verify', authenticate, authController.verify2FA);
router.post('/2fa/disable', authenticate, authController.disable2FA);
router.post('/verify-2fa', authController.verify2FA);

router.post('/set-security-pin', authenticate, authController.setSecurityPin);
router.post('/verify-security-pin', authenticate, authController.verifySecurityPin);

router.post('/logout', authenticate, authController.logout);

// Play Console / legal web delete-account page
router.post('/delete-with-otp', otpVerifyLimiter, authController.deleteWithOtp);

module.exports = router;
