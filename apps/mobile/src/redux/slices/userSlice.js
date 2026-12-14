import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getProfile,
  updateProfile,
  updateProfilePicture,
  searchUsers,
  updatePrivacySettings,
  blockUser,
  unblockUser,
  getBlockedUsers,
} from '../../services/userService';

export const getProfileAsync = createAsyncThunk(
  'user/getProfile',
  async (_, { rejectWithValue }) => {
    try {
      const response = await getProfile();
      return response.user;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to get profile');
    }
  }
);

export const updateProfileAsync = createAsyncThunk(
  'user/updateProfile',
  async (profileData, { rejectWithValue }) => {
    try {
      const response = await updateProfile(profileData);
      // Update AsyncStorage with new user data
      await AsyncStorage.setItem('@user_data', JSON.stringify(response.user));
      return response.user;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update profile');
    }
  }
);

export const updateProfilePictureAsync = createAsyncThunk(
  'user/updateProfilePicture',
  async (profilePicture, { rejectWithValue }) => {
    try {
      const response = await updateProfilePicture({ profilePicture });
      return response.user;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update profile picture');
    }
  }
);

export const searchUsersAsync = createAsyncThunk(
  'user/searchUsers',
  async (query, { rejectWithValue }) => {
    try {
      console.log('userSlice: searchUsersAsync called with query:', query);
      const response = await searchUsers(query);
      console.log('userSlice: searchUsersAsync response:', response);
      console.log('userSlice: searchUsersAsync response.users:', response.users);
      return response.users;
    } catch (error) {
      console.error('userSlice: searchUsersAsync error:', error);
      console.error('userSlice: Error response data:', error.response?.data);
      return rejectWithValue(error.response?.data?.message || 'Failed to search users');
    }
  }
);

export const updatePrivacySettingsAsync = createAsyncThunk(
  'user/updatePrivacySettings',
  async (settings, { rejectWithValue }) => {
    try {
      const response = await updatePrivacySettings(settings);
      return response.user;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update privacy settings');
    }
  }
);

export const blockUserAsync = createAsyncThunk(
  'user/blockUser',
  async (userId, { rejectWithValue }) => {
    try {
      await blockUser(userId);
      return userId;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to block user');
    }
  }
);

export const unblockUserAsync = createAsyncThunk(
  'user/unblockUser',
  async (userId, { rejectWithValue }) => {
    try {
      await unblockUser(userId);
      return userId;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to unblock user');
    }
  }
);

export const getBlockedUsersAsync = createAsyncThunk(
  'user/getBlockedUsers',
  async (_, { rejectWithValue }) => {
    try {
      const response = await getBlockedUsers();
      return response.blockedUsers;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to get blocked users');
    }
  }
);

const userSlice = createSlice({
  name: 'user',
  initialState: {
    profile: null,
    searchResults: [],
    blockedUsers: [],
    isLoading: false,
    error: null,
  },
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    clearSearchResults: (state) => {
      state.searchResults = [];
    },
  },
  extraReducers: (builder) => {
    builder
      // Get Profile
      .addCase(getProfileAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(getProfileAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.profile = action.payload;
      })
      .addCase(getProfileAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Update Profile
      .addCase(updateProfileAsync.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(updateProfileAsync.fulfilled, (state, action) => {
        state.isLoading = false;
        state.profile = action.payload;
      })
      .addCase(updateProfileAsync.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload;
      })
      // Update Profile Picture
      .addCase(updateProfilePictureAsync.fulfilled, (state, action) => {
        state.profile = action.payload;
      })
      // Search Users
      .addCase(searchUsersAsync.fulfilled, (state, action) => {
        state.searchResults = action.payload;
      })
      // Update Privacy Settings
      .addCase(updatePrivacySettingsAsync.fulfilled, (state, action) => {
        state.profile = action.payload;
      })
      // Block User
      .addCase(blockUserAsync.fulfilled, (state, action) => {
        if (state.profile) {
          state.profile.blockedUsers.push(action.payload);
        }
      })
      // Unblock User
      .addCase(unblockUserAsync.fulfilled, (state, action) => {
        if (state.profile) {
          state.profile.blockedUsers = state.profile.blockedUsers.filter(id => id !== action.payload);
        }
      })
      // Get Blocked Users
      .addCase(getBlockedUsersAsync.fulfilled, (state, action) => {
        state.blockedUsers = action.payload;
      });
  },
});

export const { clearError, clearSearchResults } = userSlice.actions;
export default userSlice.reducer;
