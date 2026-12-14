const mongoose = require('mongoose');

const callSchema = new mongoose.Schema({
  participants: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }],
  
  caller: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  
  callType: {
    type: String,
    enum: ['voice', 'video'],
    required: true
  },
  
  callMode: {
    type: String,
    enum: ['one-to-one', 'group'],
    default: 'one-to-one'
  },
  
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    default: null
  },
  
  status: {
    type: String,
    enum: ['initiated', 'ringing', 'connected', 'ended', 'missed', 'rejected'],
    default: 'initiated'
  },
  
  startTime: {
    type: Date,
    default: null
  },
  
  endTime: {
    type: Date,
    default: null
  },
  
  duration: {
    type: Number,
    default: 0 // in seconds
  },
  
  // WebRTC signaling
  signalingData: [{
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    type: {
      type: String,
      enum: ['offer', 'answer', 'ice-candidate']
    },
    data: mongoose.Schema.Types.Mixed,
    timestamp: {
      type: Date,
      default: Date.now
    }
  }],
  
  // Call quality metrics
  qualityMetrics: {
    averageBitrate: Number,
    packetLoss: Number,
    jitter: Number,
    rtt: Number
  },
  
  missedBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  
  rejectedBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes
callSchema.index({ participants: 1 });
callSchema.index({ caller: 1 });
callSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Call', callSchema);
