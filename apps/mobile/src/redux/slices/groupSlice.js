import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import {
  getGroups,
  createGroup,
  updateGroup,
  deleteGroup,
  addMember,
  removeMember,
  sendMessage as sendGroupMessage,
  getMessages as getGroupMessages,
  leaveGroup,
} from '../../services/groupService';
import { encryptFor, ensureKeys, openMessage, plainOverCipher } from '../../utils/e2ee';

const freshGroupState = () => ({
  groups: [],
  currentGroup: null,
  messages: {},
  isLoading: false,
  error: null,
});

export const getGroupsAsync = createAsyncThunk(
  'group/getGroups',
  async (_, { rejectWithValue }) => {
    try {
      const response = await getGroups();
      return response.groups;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to get groups');
    }
  }
);

export const createGroupAsync = createAsyncThunk(
  'group/createGroup',
  async (groupData, { rejectWithValue }) => {
    try {
      const response = await createGroup(groupData);
      return response.group;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to create group');
    }
  }
);

export const updateGroupAsync = createAsyncThunk(
  'group/updateGroup',
  async ({ groupId, ...groupData }, { rejectWithValue }) => {
    try {
      const response = await updateGroup(groupId, groupData);
      return response.group;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update group');
    }
  }
);

export const deleteGroupAsync = createAsyncThunk(
  'group/deleteGroup',
  async (groupId, { rejectWithValue }) => {
    try {
      await deleteGroup(groupId);
      return groupId;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to delete group');
    }
  }
);

export const sendGroupMessageAsync = createAsyncThunk(
  'group/sendMessage',
  async ({ groupId, content, messageType, mediaUrl, mediaMetadata }, { getState, rejectWithValue }) => {
    try {
      const state = getState();
      const myId = state.auth.user?._id || state.auth.user?.id;
      const group = (state.group.groups || []).find((g) => (g._id || g.id) === groupId);
      let myKey = state.auth.user?.e2eePublicKey;
      if (!myKey) {
        try { myKey = (await ensureKeys()).publicKey; } catch (e) {}
      }
      const others = (group?.memberUsers || [])
        .map((u) => ({ id: u._id || u.id, publicKey: u.e2eePublicKey }))
        .filter((r) => r.id && r.id !== myId && r.publicKey);
      const recipients = [...others];
      if (myId && myKey) recipients.push({ id: myId, publicKey: myKey });
      const packed = JSON.stringify({
        text: content ?? '',
        messageType: messageType || 'text',
        mediaUrl: mediaUrl || null,
        mediaMetadata: mediaMetadata || null,
      });
      // Prefer E2EE; if nobody has keys yet (solo group / fresh members),
      // send plaintext so the chat still works — never dump ciphertext UI.
      let payloadContent = content ?? '';
      if (recipients.length) {
        const envelope = await encryptFor(recipients, packed);
        if (envelope) payloadContent = envelope;
      }
      const response = await sendGroupMessage(groupId, {
        content: payloadContent,
        messageType: messageType || 'text',
        mediaUrl: mediaUrl || null,
        mediaMetadata: mediaMetadata || null,
      });
      return {
        groupId,
        message: {
          ...response.message,
          content,
          messageType: messageType || response.message?.messageType || 'text',
          mediaUrl: mediaUrl || response.message?.mediaUrl || null,
          mediaMetadata: mediaMetadata || response.message?.mediaMetadata || null,
          locked: false,
        },
      };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || error.message || 'Failed to send message');
    }
  }
);

export const getGroupMessagesAsync = createAsyncThunk(
  'group/getMessages',
  async ({ groupId, page }, { getState, rejectWithValue }) => {
    try {
      const response = await getGroupMessages(groupId, page);
      const myId = getState().auth.user?._id || getState().auth.user?.id;
      const messages = await Promise.all((response.messages || []).map((m) => openMessage(m, myId)));
      return { groupId, messages, hasMore: false };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to get messages');
    }
  }
);

export const leaveGroupAsync = createAsyncThunk(
  'group/leaveGroup',
  async (groupId, { rejectWithValue }) => {
    try {
      const response = await leaveGroup(groupId);
      return { groupId };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to leave group');
    }
  }
);

const messageTime = (m) => Date.parse(m?.createdAt || '') || 0;
const sortMessages = (list) =>
  [...list].sort((a, b) => messageTime(a) - messageTime(b) || String(a?._id || '').localeCompare(String(b?._id || '')));
const mergeMessages = (existing, incoming) => {
  const map = new Map();
  (existing || []).forEach((m) => { if (m?._id) map.set(m._id, m); });
  (incoming || []).forEach((m) => {
    if (!m?._id) return;
    // Prefer local readable plaintext over empty/locked server husks so
    // reopening a group never "deletes" already-seen messages.
    map.set(m._id, plainOverCipher(map.get(m._id), m));
  });
  return sortMessages(map.values());
};

const groupSlice = createSlice({
  name: 'group',
  initialState: freshGroupState(),
  reducers: {
    setCurrentGroup: (state, action) => {
      state.currentGroup = action.payload;
    },
    addGroupMessage: (state, action) => {
      const { groupId, message } = action.payload;
      if (!message || !message._id) return;
      if (!state.messages[groupId]) {
        state.messages[groupId] = [];
      }
      const existingIndex = state.messages[groupId].findIndex((m) => m._id === message._id);
      if (existingIndex === -1) {
        state.messages[groupId].push(message);
      } else {
        state.messages[groupId][existingIndex] = plainOverCipher(state.messages[groupId][existingIndex], message);
      }
      state.messages[groupId] = sortMessages(state.messages[groupId]);
    },
    clearError: (state) => {
      state.error = null;
    },
    restoreLocal: (state, action) => {
      const { groups, messages } = action.payload || {};
      if (Array.isArray(groups) && groups.length) state.groups = groups;
      if (messages && typeof messages === 'object') {
        state.messages = { ...state.messages, ...messages };
      }
    },
  },
  extraReducers: (builder) => {
    builder
      // Get Groups
      .addCase(getGroupsAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(getGroupsAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.groups = action.payload;
      })
      .addCase(getGroupsAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Create Group
      .addCase(createGroupAsync.fulfilled, (state, action) => {
        state.groups.unshift(action.payload);
      })
      // Update Group
      .addCase(updateGroupAsync.fulfilled, (state, action) => {
        const index = state.groups.findIndex(g => g._id === action.payload._id);
        if (index !== -1) {
          state.groups[index] = action.payload;
        }
      })
      // Delete Group
      .addCase(deleteGroupAsync.fulfilled, (state, action) => {
        state.groups = state.groups.filter(g => g._id !== action.payload);
      })
      // Send Group Message
      .addCase(sendGroupMessageAsync.fulfilled, (state, action) => {
        const { groupId, message } = action.payload;
        if (!message || !message._id) return;
        if (!state.messages[groupId]) {
          state.messages[groupId] = [];
        }
        const idx = state.messages[groupId].findIndex((m) => m._id === message._id);
        if (idx === -1) {
          state.messages[groupId].push(message);
        } else {
          // Socket may have arrived first with ciphertext — keep plaintext.
          state.messages[groupId][idx] = plainOverCipher(state.messages[groupId][idx], message);
        }
        state.messages[groupId] = sortMessages(state.messages[groupId]);
      })
      // Get Group Messages
      .addCase('auth/logout/fulfilled', () => freshGroupState())
      .addCase('auth/logout/rejected', () => freshGroupState())
      .addCase(getGroupMessagesAsync.fulfilled, (state, action) => {
        const { groupId, messages } = action.payload;
        if (!state.messages[groupId]) {
          state.messages[groupId] = [];
        }
        state.messages[groupId] = mergeMessages(state.messages[groupId], messages);
      })
      // Leave Group
      .addCase(leaveGroupAsync.fulfilled, (state, action) => {
        state.groups = state.groups.filter(g => g._id !== action.payload.groupId);
        delete state.messages[action.payload.groupId];
      });
  },
});

export const { setCurrentGroup, addGroupMessage, clearError, restoreLocal } = groupSlice.actions;
export default groupSlice.reducer;
