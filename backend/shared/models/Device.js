const mongoose = require('mongoose');

const deviceSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  
  deviceId: {
    type: String,
    required: true
  },
  
  deviceName: {
    type: String,
    required: true
  },
  
  platform: {
    type: String,
    enum: ['android', 'ios', 'web'],
    required: true
  },
  
  deviceModel: {
    type: String,
    default: null
  },
  
  osVersion: {
    type: String,
    default: null
  },
  
  appVersion: {
    type: String,
    default: null
  },
  
  pushToken: {
    type: String,
    default: null
  },
  
  isActive: {
    type: Boolean,
    default: true
  },
  
  lastActive: {
    type: Date,
    default: Date.now
  },
  
  loginHistory: [{
    timestamp: {
      type: Date,
      default: Date.now
    },
    ipAddress: String,
    location: String,
    userAgent: String
  }],
  
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes
deviceSchema.index({ user: 1 });
deviceSchema.index({ deviceId: 1 });

module.exports = mongoose.model('Device', deviceSchema);
