import api from './api';

export const getChats = async () => {
  return api.get('/chats');
};

export const createChat = async (userId) => {
  console.log('chatService.createChat - Sending request with userId:', userId);
  try {
    const response = await api.post('/chats', { userId });
    console.log('chatService.createChat - Response:', response);
    return response;
  } catch (error) {
    console.error('chatService.createChat - Error:', error);
    console.error('chatService.createChat - Error response:', error.response);
    throw error;
  }
};

export const getChat = async (chatId) => {
  return api.get(`/chats/${chatId}`);
};

export const deleteChat = async (chatId) => {
  return api.delete(`/chats/${chatId}`);
};

export const sendMessage = async (chatId, messageData) => {
  return api.post(`/chats/${chatId}/messages`, messageData);
};

export const getMessages = async (chatId, page = 1) => {
  return api.get(`/chats/${chatId}/messages?page=${page}`);
};

export const editMessage = async (chatId, messageId, content) => {
  return api.put(`/chats/${chatId}/messages/${messageId}`, content);
};

export const deleteMessage = async (chatId, messageId) => {
  return api.delete(`/chats/${chatId}/messages/${messageId}`);
};

export const replyToMessage = async (chatId, messageId, content) => {
  return api.post(`/chats/${chatId}/messages/${messageId}/reply`, { content });
};

export const reactToMessage = async (chatId, messageId, emoji) => {
  return api.post(`/chats/${chatId}/messages/${messageId}/react`, { emoji });
};

export const forwardMessage = async (chatId, messageId, targetChatId) => {
  return api.post(`/chats/${chatId}/messages/${messageId}/forward`, { targetChatId });
};

export const pinChat = async (chatId, isPinned) => {
  return api.put(`/chats/${chatId}/pin`, { isPinned });
};

export const archiveChat = async (chatId, isArchived) => {
  return api.put(`/chats/${chatId}/archive`, { isArchived });
};

export const muteChat = async (chatId, isMuted, mutedUntil) => {
  return api.put(`/chats/${chatId}/mute`, { isMuted, mutedUntil });
};

export const favoriteChat = async (chatId, isFavorite) => {
  return api.put(`/chats/${chatId}/favorite`, { isFavorite });
};

export const setChatAutoDelete = async (chatId, days) => {
  return api.put(`/chats/${chatId}/auto-delete`, { days });
};

export const clearChat = async (chatId) => {
  return api.post(`/chats/${chatId}/clear`);
};

export const markAsRead = async (chatId) => {
  return api.post(`/chats/${chatId}/mark-read`);
};

export const starMessage = async (chatId, messageId, payload) => {
  const isStarred = typeof payload === 'object' ? !!payload?.isStarred : !!payload;
  return api.post(`/chats/${chatId}/messages/${messageId}/star`, { isStarred });
};

export const getStarredMessages = async () => {
  return api.get('/chats/starred-messages');
};

export const setTypingStatus = async (chatId, isTyping) => {
  return api.post(`/chats/${chatId}/typing`, { isTyping });
};
