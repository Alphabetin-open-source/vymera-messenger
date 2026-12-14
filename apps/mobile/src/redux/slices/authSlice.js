import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sendOTP, verifyOTP, register, login, logout, completeProfile } from '../../services/authService';
import { clearKeys } from '../../utils/e2ee';

const AUTH_TOKEN_KEY = '@auth_token';
const USER_KEY = '@user_data';

export const sendOTPAsync = createAsyncThunk(
  'auth/sendOTP',
  async ({ countryCode, mobileNumber }, { rejectWithValue }) => {
    try {
      console.log('authSlice: sendOTPAsync called with', { countryCode, mobileNumber });
      const response = await sendOTP(countryCode, mobileNumber);
      console.log('authSlice: sendOTPAsync success', response);
      return response;
    } catch (error) {
      console.error('authSlice: sendOTPAsync error', error);
      const errorMessage = error.response?.data?.message || error.message || 'Failed to send OTP';
      console.error('authSlice: Rejected with message:', errorMessage);
      return rejectWithValue(errorMessage);
    }
  }
);

export const verifyOTPAsync = createAsyncThunk(
  'auth/verifyOTP',
  async ({ countryCode, mobileNumber, otp, device }, { rejectWithValue }) => {
    try {
      const response = await verifyOTP(countryCode, mobileNumber, otp, device);
      
      // Save token and user data
      await AsyncStorage.setItem(AUTH_TOKEN_KEY, response.token);
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(response.user));
      
      return response;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to verify OTP');
    }
  }
);

export const registerAsync = createAsyncThunk(
  'auth/register',
  async (userData, { rejectWithValue }) => {
    try {
      const response = await register(userData);
      
      // Update stored user data
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(response.user));
      
      return response;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Registration failed');
    }
  }
);

export const loginAsync = createAsyncThunk(
  'auth/login',
  async ({ countryCode, mobileNumber, otp }, { rejectWithValue }) => {
    try {
      const response = await login(countryCode, mobileNumber, otp);
      
      // Save token and user data
      await AsyncStorage.setItem(AUTH_TOKEN_KEY, response.token);
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(response.user));
      
      return response;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Login failed');
    }
  }
);

export const logoutAsync = createAsyncThunk(
  'auth/logout',
  async (opts = {}) => {
    // The server call is best-effort — it can fail on a dead network or
    // an already-expired token, but the user must still be logged out
    // locally. Never let it block the sign-out flow.
    // skipServer: used when this device was kicked via force-logout (avoids loops).
    if (!opts?.skipServer) {
      try {
        await logout();
      } catch (e) {
        console.warn('Server logout failed (continuing anyway):', e.message);
      }
    }
    try {
      const keys = await AsyncStorage.getAllKeys();
      const drop = keys.filter((k) => k.startsWith('@cache_') || k.startsWith('@local_') || k.startsWith('@history_'));
      if (drop.length) await AsyncStorage.multiRemove(drop);
    } catch (e) {}
    try { await clearKeys(); } catch (e) {}
    await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
    await AsyncStorage.removeItem(USER_KEY);
    return { success: true };
  }
);

export const completeProfileAsync = createAsyncThunk(
  'auth/completeProfile',
  async (profileData, { rejectWithValue }) => {
    try {
      const response = await completeProfile(profileData);
      
      // Update stored user data
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(response.user));
      
      return response;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update profile');
    }
  }
);

export const loadStoredAuth = createAsyncThunk(
  'auth/loadStoredAuth',
  async (_, { rejectWithValue }) => {
    try {
      const token = await AsyncStorage.getItem(AUTH_TOKEN_KEY);
      const userJson = await AsyncStorage.getItem(USER_KEY);
      const user = userJson ? JSON.parse(userJson) : null;
      
      return { token, user };
    } catch (error) {
      return rejectWithValue('Failed to load stored auth');
    }
  }
);

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: null,
    token: null,
    isAuthenticated: false,
    isLoading: false,
    error: null,
    otpSent: false,
    needsProfile: false,
  },
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    clearOTP: (state) => {
      state.otpSent = false;
    },
    updateUser: (state, action) => {
      state.user = { ...state.user, ...action.payload };
    },
  },
  extraReducers: (builder) => {
    builder
      // Send OTP
      .addCase(sendOTPAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(sendOTPAsync.fulfilled, (state) => {
        state.isLoading = false;
        state.otpSent = true;
      })
      .addCase(sendOTPAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Verify OTP
      .addCase(verifyOTPAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(verifyOTPAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.token = action.payload.token;
        state.user = {
          ...action.payload.user,
          _id: action.payload.user._id || action.payload.user.id,
        };
        state.isAuthenticated = true;
        state.otpSent = false;
        state.needsProfile = action.payload.user.needsProfile;
      })
      .addCase(verifyOTPAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Register
      .addCase(registerAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(registerAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.user = action.payload.user;
        state.needsProfile = false;
      })
      .addCase(registerAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Login
      .addCase(loginAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(loginAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.token = action.payload.token;
        state.user = action.payload.user;
        state.isAuthenticated = true;
        state.needsProfile = false; // Don't require profile completion after login
      })
      .addCase(loginAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Logout
      .addCase(logoutAsync.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(logoutAsync.fulfilled, (state) => {
        state.isLoading = false;
        state.user = null;
        state.token = null;
        state.isAuthenticated = false;
        state.otpSent = false;
        state.needsProfile = false;
        state.error = null;
      })
      .addCase(logoutAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
        // Even on error, clear auth state
        state.user = null;
        state.token = null;
        state.isAuthenticated = false;
      })
      // Complete Profile
      .addCase(completeProfileAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(completeProfileAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.user = action.payload.user;
        state.needsProfile = false;
      })
      .addCase(completeProfileAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Load Stored Auth
      .addCase(loadStoredAuth.fulfilled, (state, action) => {
        if (action.payload.token && action.payload.user) {
          state.token = action.payload.token;
          state.user = {
            ...action.payload.user,
            _id: action.payload.user._id || action.payload.user.id,
          };
          state.isAuthenticated = true;
          state.needsProfile = false; // Don't require profile completion
        }
      });
  },
});

export const { clearError, clearOTP, updateUser } = authSlice.actions;
export default authSlice.reducer;
