import api from './api';

export const getStatuses = () => api.get('/status');

export const fetchStatusSongs = (q = '') =>
  api.get('/status/songs', { params: q ? { q } : {} });

export const createStatus = (body) => api.post('/status', body);

export const markStatusViewed = (id) => api.post(`/status/${id}/view`);

export const getStatusViewers = (id) => api.get(`/status/${id}/viewers`);

export const deleteStatus = (id) => api.delete(`/status/${id}`);

export const tagStatus = (id, userId) => api.post(`/status/${id}/tag`, { userId });

export const reactToStatus = (id, emoji) => api.post(`/status/${id}/react`, { emoji });

export const getStatusReactions = (id) => api.get(`/status/${id}/reactions`);
