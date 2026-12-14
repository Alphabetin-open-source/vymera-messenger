import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import {
  initiateCall,
  answerCall,
  rejectCall,
  endCall,
  getCallHistory,
} from '../../services/callService';

export const initiateCallAsync = createAsyncThunk(
  'call/initiateCall',
  async ({ userId, callType }, { rejectWithValue }) => {
    try {
      const response = await initiateCall({ userId, callType });
      return response.call;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to initiate call');
    }
  }
);

export const answerCallAsync = createAsyncThunk(
  'call/answerCall',
  async (callId, { rejectWithValue }) => {
    try {
      const response = await answerCall(callId);
      return response.call;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to answer call');
    }
  }
);

export const rejectCallAsync = createAsyncThunk(
  'call/rejectCall',
  async (callId, { rejectWithValue }) => {
    try {
      const response = await rejectCall(callId);
      return response.call;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to reject call');
    }
  }
);

export const endCallAsync = createAsyncThunk(
  'call/endCall',
  async (callId, { rejectWithValue }) => {
    try {
      const response = await endCall(callId);
      return response.call;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to end call');
    }
  }
);

export const getCallHistoryAsync = createAsyncThunk(
  'call/getCallHistory',
  async (page, { rejectWithValue }) => {
    try {
      const response = await getCallHistory(page);
      return { calls: response.calls, hasMore: response.hasMore };
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to get call history');
    }
  }
);

const callSlice = createSlice({
  name: 'call',
  initialState: {
    currentCall: null,
    callHistory: [],
    isIncomingCall: false,
    isCallActive: false,
    isLoading: false,
    error: null,
  },
  reducers: {
    setIncomingCall: (state, action) => {
      state.isIncomingCall = action.payload;
    },
    setCurrentCall: (state, action) => {
      state.currentCall = action.payload;
      state.isCallActive = !!action.payload;
    },
    clearError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Initiate Call
      .addCase(initiateCallAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(initiateCallAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.currentCall = action.payload;
        state.isCallActive = true;
      })
      .addCase(initiateCallAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Answer Call
      .addCase(answerCallAsync.fulfilled, (state, action) => {
        state.currentCall = action.payload;
        state.isCallActive = true;
        state.isIncomingCall = false;
      })
      // Reject Call
      .addCase(endCallAsync.fulfilled, (state, action) => {
        if (action.payload) state.callHistory.unshift(action.payload);
        state.currentCall = null;
        state.isCallActive = false;
        state.isIncomingCall = false;
      })
      .addCase(rejectCallAsync.fulfilled, (state, action) => {
        if (action.payload) state.callHistory.unshift(action.payload);
        state.currentCall = null;
        state.isCallActive = false;
        state.isIncomingCall = false;
      })
      .addCase(getCallHistoryAsync.fulfilled, (state, action) => {
        state.callHistory = action.payload.calls || [];
      })
      .addCase('auth/logout/fulfilled', (state) => {
        state.callHistory = [];
        state.currentCall = null;
        state.isCallActive = false;
        state.isIncomingCall = false;
      })
      .addCase('auth/logout/rejected', (state) => {
        state.callHistory = [];
        state.currentCall = null;
        state.isCallActive = false;
        state.isIncomingCall = false;
      });
  },
});

export const { setIncomingCall, setCurrentCall, clearError } = callSlice.actions;
export default callSlice.reducer;
