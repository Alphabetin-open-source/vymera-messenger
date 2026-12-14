const mongoose = require('mongoose');

const securityLogSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  
  eventType: {
    type: String,
    enum: [
      'login',
      'logout',
      'otp_verification',
      'otp_failed',
      'account_blocked',
      'password_change',
      'pin_change',
      '2fa_enabled',
      '2fa_disabled',
      'suspicious_login',
      'device_added',
      'device_removed',
      'profile_updated',
      'account_suspended',
      'account_deleted'
    ],
    required: true
  },
  
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  
  ipAddress: {
    type: String,
    default: null
  },
  
  location: {
    type: String,
    default: null
  },
  
  userAgent: {
    type: String,
    default: null
  },
  
  device: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Device',
    default: null
  },
  
  severity: {
    type: String,
    enum: ['info', 'warning', 'critical'],
    default: 'info'
  },
  
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes
securityLogSchema.index({ user: 1, createdAt: -1 });
securityLogSchema.index({ eventType: 1 });
securityLogSchema.index({ severity: 1 });

module.exports = mongoose.model('SecurityLog', securityLogSchema);
