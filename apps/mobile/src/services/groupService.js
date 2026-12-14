import api from './api';

export const getGroups = async () => {
  return api.get('/groups');
};

export const createGroup = async (groupData) => {
  return api.post('/groups', groupData);
};

export const getGroup = async (groupId) => {
  return api.get(`/groups/${groupId}`);
};

export const updateGroup = async (groupId, groupData) => {
  return api.put(`/groups/${groupId}`, groupData);
};

export const deleteGroup = async (groupId) => {
  return api.delete(`/groups/${groupId}`);
};

export const addMember = async (groupId, userId) => {
  return api.post(`/groups/${groupId}/members`, { userId });
};

export const removeMember = async (groupId, userId) => {
  return api.delete(`/groups/${groupId}/members/${userId}`);
};

export const makeAdmin = async (groupId, userId) => {
  return api.put(`/groups/${groupId}/members/${userId}/admin`);
};

export const removeAdmin = async (groupId, userId) => {
  return api.delete(`/groups/${groupId}/members/${userId}/admin`);
};

export const getMembers = async (groupId) => {
  return api.get(`/groups/${groupId}/members`);
};

export const updatePermissions = async (groupId, permissions) => {
  return api.put(`/groups/${groupId}/permissions`, permissions);
};

export const sendMessage = async (groupId, messageData) => {
  return api.post(`/groups/${groupId}/messages`, messageData);
};

export const getMessages = async (groupId, page = 1) => {
  return api.get(`/groups/${groupId}/messages?page=${page}`);
};

export const editMessage = async (groupId, messageId, content) => {
  return api.put(`/groups/${groupId}/messages/${messageId}`, { content });
};

export const deleteMessage = async (groupId, messageId) => {
  return api.delete(`/groups/${groupId}/messages/${messageId}`);
};

export const pinMessage = async (groupId, messageId) => {
  return api.post(`/groups/${groupId}/pin-message`, { messageId });
};

export const unpinMessage = async (groupId, messageId) => {
  return api.delete(`/groups/${groupId}/pin-message/${messageId}`);
};

export const getPinnedMessages = async (groupId) => {
  return api.get(`/groups/${groupId}/pinned-messages`);
};

export const leaveGroup = async (groupId) => {
  return api.put(`/groups/${groupId}/leave`);
};

export const getGroupInvite = async (groupId) => {
  return api.get(`/groups/${groupId}/invite`);
};

export const joinGroupByInvite = async (code) => {
  return api.post(`/groups/join/${encodeURIComponent(code)}`);
};

export const muteGroup = async (groupId, isMuted, mutedUntil) => {
  return api.put(`/groups/${groupId}/mute`, { isMuted, mutedUntil });
};

export const archiveGroup = async (groupId, isArchived) => {
  return api.put(`/groups/${groupId}/archive`, { isArchived });
};
