import api from './api';

export const listChannels = () => api.get('/channels');

export const createChannel = (body) => api.post('/channels', body);

export const myChannels = () => api.get('/channels/mine');

export const getChannel = (channelId) => api.get(`/channels/${channelId}`);

export const joinChannel = (channelId) => api.post(`/channels/${channelId}/subscribe`);

export const leaveChannel = (channelId) => api.delete(`/channels/${channelId}/unsubscribe`);

export const getChannelPosts = (channelId, limit = 40) =>
  api.get(`/channels/${channelId}/posts`, { params: { limit } });

export const createChannelPost = (channelId, body) =>
  api.post(`/channels/${channelId}/posts`, body);

export const updateChannel = (channelId, body) =>
  api.put(`/channels/${channelId}`, body);

export const getChannelSubscribers = (channelId) =>
  api.get(`/channels/${channelId}/subscribers`);

export const getChannelInvite = (channelId) =>
  api.get(`/channels/${channelId}/invite`);

export const joinChannelByUsername = (username) =>
  api.post(`/channels/join/${encodeURIComponent(username)}`);
