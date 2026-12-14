const mongoose = require('mongoose');

const groupSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true
  },
  groupPicture: {
    type: String,
    default: null
  },
  description: {
    type: String,
    default: ''
  },
  
  // Members
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  admins: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  members: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    joinedAt: {
      type: Date,
      default: Date.now
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  }],
  
  // Permissions
  permissions: {
    whoCanSendMessages: {
      type: String,
      enum: ['everyone', 'admins'],
      default: 'everyone'
    },
    whoCanEditGroupInfo: {
      type: String,
      enum: ['everyone', 'admins'],
      default: 'admins'
    },
    whoCanAddMembers: {
      type: String,
      enum: ['everyone', 'admins'],
      default: 'admins'
    }
  },
  
  // Messages (similar to chat)
  messages: [{
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    content: {
      type: String,
      required: true
    },
    messageType: {
      type: String,
      enum: ['text', 'image', 'video', 'audio', 'document', 'sticker'],
      default: 'text'
    },
    mediaUrl: {
      type: String,
      default: null
    },
    mediaMetadata: {
      fileName: String,
      fileSize: Number,
      duration: Number,
      width: Number,
      height: Number,
      mimeType: String
    },
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message'
    },
    reactions: [{
      user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      },
      emoji: String
    }],
    mentions: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }],
    isEdited: {
      type: Boolean,
      default: false
    },
    editedAt: {
      type: Date,
      default: null
    },
    isDeleted: {
      type: Boolean,
      default: false
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  
  lastMessage: {
    type: mongoose.Schema.Types.ObjectId
  },
  
  // Pinned messages
  pinnedMessages: [{
    type: mongoose.Schema.Types.ObjectId
  }],
  
  // Member settings
  memberSettings: {
    type: Map,
    of: {
      isMuted: Boolean,
      mutedUntil: Date,
      isPinned: Boolean,
      isArchived: Boolean
    },
    default: {}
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
groupSchema.index({ owner: 1 });
groupSchema.index({ 'members.user': 1 });

module.exports = mongoose.model('Group', groupSchema);
