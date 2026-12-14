// Tracks which chat screen is currently open so notifications
// don't double-notify for the conversation being viewed.
let activeChatId = null;

export const setActiveChat = (chatId) => {
  activeChatId = chatId;
};

export const getActiveChat = () => activeChatId;
