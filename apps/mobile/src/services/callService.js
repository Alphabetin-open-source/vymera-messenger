import api from './api';

export const initiateCall = async ({ userId, callType }) => {
  return api.post('/calls', { userId, callType });
};

export const answerCall = async (callId) => {
  return api.post(`/calls/${callId}/answer`);
};

export const rejectCall = async (callId) => {
  return api.post(`/calls/${callId}/reject`);
};

export const endCall = async (callId) => {
  return api.post(`/calls/${callId}/end`);
};

export const getCall = async (callId) => {
  return api.get(`/calls/${callId}`);
};

export const getCallHistory = async (page = 1) => {
  return api.get(`/calls?page=${page}`);
};

export const sendSignal = async (callId, { type, data }) => {
  return api.post(`/calls/${callId}/signal`, { type, data });
};

export const startConference = async (body) => {
  return api.post('/calls/conference', body);
};

export const initiateGroupCall = async ({ groupId, callType }) => {
  return api.post('/calls/group', { groupId, callType });
};

export const joinGroupCall = async (callId) => {
  return api.post(`/calls/group/${callId}/join`);
};

export const leaveGroupCall = async (callId) => {
  return api.post(`/calls/group/${callId}/leave`);
};
