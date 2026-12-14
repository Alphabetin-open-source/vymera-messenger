import AsyncStorage from '@react-native-async-storage/async-storage';
import api, { resolveApiBaseUrl } from './api';

// React Native's fetch adapter drops file parts. XMLHttpRequest is the
// path that actually uploads a photo or video from the phone.
const uploadWithXhr = async (file, onProgress) => {
  const base = await resolveApiBaseUrl();
  const token = await AsyncStorage.getItem('@auth_token');
  const url = `${String(base).replace(/\/$/, '')}/media/upload`;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.timeout = 120000;
    const form = new FormData();
    form.append('file', {
      uri: file.uri,
      type: file.type || 'application/octet-stream',
      name: file.name || `upload-${Date.now()}`,
    });
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      if (xhr.status >= 200 && xhr.status < 300 && (data.url || data.mediaUrl)) {
        resolve(data);
        return;
      }
      reject(new Error(data.message || 'Upload failed'));
    };
    xhr.onerror = () => reject(new Error('Could not reach the server'));
    xhr.ontimeout = () => reject(new Error('Upload timed out'));
    if (typeof onProgress === 'function') {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(event.loaded / event.total);
        }
      };
    }
    xhr.send(form);
  });
};

export const uploadMedia = async (file, onProgress) => {
  if (typeof XMLHttpRequest === 'function') return uploadWithXhr(file, onProgress);
  const formData = new FormData();
  formData.append('file', {
    uri: file.uri,
    type: file.type,
    name: file.name,
  });
  return api.post('/media/upload', formData, { timeout: 120000 });
};

export const uploadImage = async (image) => {
  const formData = new FormData();
  formData.append('image', {
    uri: image.uri,
    type: image.type,
    name: image.name,
  });

  return api.post('/media/upload/image', formData, { timeout: 60000 });
};

export const uploadVideo = async (video) => {
  const formData = new FormData();
  formData.append('video', {
    uri: video.uri,
    type: video.type,
    name: video.name,
  });

  return api.post('/media/upload/video', formData, { timeout: 120000 });
};

export const uploadAudio = async (audio) => {
  const formData = new FormData();
  formData.append('audio', {
    uri: audio.uri,
    type: audio.type,
    name: audio.name,
  });

  return api.post('/media/upload/audio', formData, { timeout: 60000 });
};

export const uploadDocument = async (document) => {
  const formData = new FormData();
  formData.append('document', {
    uri: document.uri,
    type: document.type,
    name: document.name,
  });

  return api.post('/media/upload/document', formData, { timeout: 120000 });
};
