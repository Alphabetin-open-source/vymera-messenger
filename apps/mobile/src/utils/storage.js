import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEYS = {
  USER: '@alpha_user',
  CHATS: '@alpha_chats',
  MESSAGES: '@alpha_messages',
  GROUPS: '@alpha_groups',
  GROUP_MESSAGES: '@alpha_group_messages',
  OFFLINE_QUEUE: '@alpha_offline_queue',
};

// Save data to AsyncStorage
export const saveData = async (key, data) => {
  try {
    const jsonValue = JSON.stringify(data);
    await AsyncStorage.setItem(key, jsonValue);
    return true;
  } catch (error) {
    console.error('Error saving data:', error);
    return false;
  }
};

// Load data from AsyncStorage
export const loadData = async (key) => {
  try {
    const jsonValue = await AsyncStorage.getItem(key);
    return jsonValue != null ? JSON.parse(jsonValue) : null;
  } catch (error) {
    console.error('Error loading data:', error);
    return null;
  }
};

// Remove data from AsyncStorage
export const removeData = async (key) => {
  try {
    await AsyncStorage.removeItem(key);
    return true;
  } catch (error) {
    console.error('Error removing data:', error);
    return false;
  }
};

// Clear all data
export const clearAllData = async () => {
  try {
    await AsyncStorage.clear();
    return true;
  } catch (error) {
    console.error('Error clearing data:', error);
    return false;
  }
};

// Save user data
export const saveUser = async (user) => {
  return await saveData(STORAGE_KEYS.USER, user);
};

// Load user data
export const loadUser = async () => {
  return await loadData(STORAGE_KEYS.USER);
};

// Save chats
export const saveChats = async (chats) => {
  return await saveData(STORAGE_KEYS.CHATS, chats);
};

// Load chats
export const loadChats = async () => {
  return await loadData(STORAGE_KEYS.CHATS);
};

// Save messages for a chat
export const saveMessages = async (chatId, messages) => {
  const allMessages = await loadData(STORAGE_KEYS.MESSAGES) || {};
  allMessages[chatId] = messages;
  return await saveData(STORAGE_KEYS.MESSAGES, allMessages);
};

// Load messages for a chat
export const loadMessages = async (chatId) => {
  const allMessages = await loadData(STORAGE_KEYS.MESSAGES) || {};
  return allMessages[chatId] || [];
};

// Save groups
export const saveGroups = async (groups) => {
  return await saveData(STORAGE_KEYS.GROUPS, groups);
};

// Load groups
export const loadGroups = async () => {
  return await loadData(STORAGE_KEYS.GROUPS);
};

// Save group messages
export const saveGroupMessages = async (groupId, messages) => {
  const allMessages = await loadData(STORAGE_KEYS.GROUP_MESSAGES) || {};
  allMessages[groupId] = messages;
  return await saveData(STORAGE_KEYS.GROUP_MESSAGES, allMessages);
};

// Load group messages
export const loadGroupMessages = async (groupId) => {
  const allMessages = await loadData(STORAGE_KEYS.GROUP_MESSAGES) || {};
  return allMessages[groupId] || [];
};

// Add to offline queue (for syncing when online)
export const addToOfflineQueue = async (action) => {
  const queue = await loadData(STORAGE_KEYS.OFFLINE_QUEUE) || [];
  queue.push({
    ...action,
    timestamp: new Date().toISOString(),
  });
  return await saveData(STORAGE_KEYS.OFFLINE_QUEUE, queue);
};

// Load offline queue
export const loadOfflineQueue = async () => {
  return await loadData(STORAGE_KEYS.OFFLINE_QUEUE) || [];
};

// Clear offline queue
export const clearOfflineQueue = async () => {
  return await removeData(STORAGE_KEYS.OFFLINE_QUEUE);
};

export default {
  saveData,
  loadData,
  removeData,
  clearAllData,
  saveUser,
  loadUser,
  saveChats,
  loadChats,
  saveMessages,
  loadMessages,
  saveGroups,
  loadGroups,
  saveGroupMessages,
  loadGroupMessages,
  addToOfflineQueue,
  loadOfflineQueue,
  clearOfflineQueue,
};
