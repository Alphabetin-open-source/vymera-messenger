const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  // Alpha Identity
  alphaId: {
    type: String,
    unique: true,
    required: true
  },
  
  // Mobile Verification
  countryCode: {
    type: String,
    required: true
  },
  mobileNumber: {
    type: String,
    required: true,
    unique: true
  },
  isMobileVerified: {
    type: Boolean,
    default: false
  },
  
  // Profile
  profilePicture: {
    type: String,
    default: null
  },
  fullName: {
    type: String,
    required: true
  },
  username: {
    type: String,
    unique: true,
    required: true
  },
  bio: {
    type: String,
    default: ''
  },
  statusMessage: {
    type: String,
    default: 'Hey there! I am using Vymera'
  },
  
  // Optional Login
  email: {
    type: String,
    unique: true,
    sparse: true
  },
  googleId: {
    type: String,
    unique: true,
    sparse: true
  },
  appleId: {
    type: String,
    unique: true,
    sparse: true
  },
  
  // Security
  password: {
    type: String,
    select: false
  },
  securityPin: {
    type: String,
    select: false
  },
  twoFactorEnabled: {
    type: Boolean,
    default: false
  },
  twoFactorMethod: {
    type: String,
    enum: ['email', 'authenticator'],
    default: null
  },
  
  // Privacy Settings
  privacySettings: {
    profilePhoto: {
      type: String,
      enum: ['everyone', 'contacts', 'nobody'],
      default: 'everyone'
    },
    lastSeen: {
      type: String,
      enum: ['everyone', 'contacts', 'nobody'],
      default: 'everyone'
    },
    statusMessage: {
      type: String,
      enum: ['everyone', 'contacts', 'nobody'],
      default: 'everyone'
    }
  },
  
  // Status
  isOnline: {
    type: Boolean,
    default: false
  },
  lastSeen: {
    type: Date,
    default: Date.now
  },
  
  // Device Management
  devices: [{
    deviceId: String,
    deviceName: String,
    platform: String,
    lastActive: Date,
    isActive: Boolean
  }],
  
  // Security
  isBlocked: {
    type: Boolean,
    default: false
  },
  isSuspended: {
    type: Boolean,
    default: false
  },
  blockedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  
  // OTP
  otp: {
    code: String,
    expiresAt: Date,
    attempts: {
      type: Number,
      default: 0
    },
    blockedUntil: Date
  },
  
  // Admin
  isAdmin: {
    type: Boolean,
    default: false
  },
  
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes
userSchema.index({ username: 1 });
userSchema.index({ mobileNumber: 1 });
userSchema.index({ alphaId: 1 });

// Methods
userSchema.methods.comparePassword = async function(password) {
  return await bcrypt.compare(password, this.password);
};

userSchema.methods.compareSecurityPin = async function(pin) {
  return await bcrypt.compare(pin, this.securityPin);
};

userSchema.methods.generateAlphaId = function() {
  return 'AC-' + Math.floor(100000000 + Math.random() * 900000000);
};

// Pre-save middleware
userSchema.pre('save', async function(next) {
  if (!this.isModified('password') && !this.isModified('securityPin')) {
    return next();
  }
  
  if (this.isModified('password') && this.password) {
    this.password = await bcrypt.hash(this.password, 10);
  }
  
  if (this.isModified('securityPin') && this.securityPin) {
    this.securityPin = await bcrypt.hash(this.securityPin, 10);
  }
  
  next();
});

module.exports = mongoose.model('User', userSchema);
