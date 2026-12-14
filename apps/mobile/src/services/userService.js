import api from './api';

export const getProfile = async () => {
  return api.get('/users/profile');
};

export const updateProfile = async (profileData) => {
  console.log('userService: Updating profile with data:', profileData);
  try {
    const result = await api.put('/users/profile', profileData);
    console.log('userService: Update profile result:', result);
    return result;
  } catch (error) {
    console.error('userService: Update profile error:', error);
    console.error('userService: Error response:', error.response);
    throw error;
  }
};

export const updateProfilePicture = async (profilePicture) => {
  return api.put('/users/profile-picture', { profilePicture });
};

export const checkUsername = async (username) => {
  return api.get(`/users/check-username/${username}`);
};

export const updateUsername = async (username) => {
  return api.put('/users/username', { username });
};

export const searchUsers = async (query) => {
  console.log('userService: Searching users with query:', query);
  try {
    const result = await api.get(`/users/search?query=${encodeURIComponent(query)}`);
    console.log('userService: Search result:', result);
    console.log('userService: Search result users:', result.users);
    console.log('userService: Search result success:', result.success);
    return result;
  } catch (error) {
    console.error('userService: Search error:', error);
    console.error('userService: Error response:', error.response);
    throw error;
  }
};

export const matchContacts = async (numbers) => {
  return api.post('/users/match-contacts', { numbers });
};

export const searchByAlphaId = async (alphaId) => {
  return api.get(`/users/search/by-alpha-id/${alphaId}`);
};

export const searchByUsername = async (username) => {
  return api.get(`/users/search/by-username/${username}`);
};

export const updatePrivacySettings = async (settings) => {
  return api.put('/users/privacy', settings);
};

export const blockUser = async (userId) => {
  return api.post(`/users/block/${userId}`);
};

export const unblockUser = async (userId) => {
  return api.post(`/users/unblock/${userId}`);
};

export const getBlockedUsers = async () => {
  return api.get('/users/blocked');
};

export const reportUser = async ({ reportedId, reason, description, messageId, reportType }) => {
  return api.post('/blocking/report', { reportedId, reason, description, messageId, reportType });
};

export const getDevices = async () => {
  return api.get('/users/devices');
};

export const registerDevice = async (deviceData) => {
  return api.post('/users/devices', deviceData);
};

export const removeDevice = async (deviceId) => {
  return api.delete(`/users/devices/${deviceId}`);
};

export const updateStatus = async (isOnline) => {
  return api.put('/users/status', { isOnline });
};
