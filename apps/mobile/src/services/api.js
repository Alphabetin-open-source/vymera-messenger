import axios from 'axios';
import Constants from 'expo-constants';

// Axios 1.x locks its XHR/fetch adapters when the module loads. In the
// Hermes release bundle those globals are not visible yet, so every
// request dies with "no suitable adapter". Call RN's fetch directly.
axios.defaults.adapter = async (config) => {
  const url = axios.getUri(config);
  const method = String(config.method || 'get').toUpperCase();
  const raw = typeof config.headers?.toJSON === 'function'
    ? config.headers.toJSON()
    : (config.headers || {});
  const headers = {};
  Object.keys(raw).forEach((key) => {
    const value = raw[key];
    if (value == null || typeof value === 'object') return;
    headers[key] = String(value);
  });
  const hasBody = method !== 'GET' && method !== 'HEAD' && config.data != null;
  let body = config.data;
  // React Native's FormData is not always `instanceof FormData` inside this
  // adapter. Stringifying it drops the file, which is why photos, profile
  // pictures and voice notes never arrived. Fetch must also set the multipart
  // boundary itself — a bare Content-Type makes multer see an empty upload.
  const isFormData = body
    && typeof body === 'object'
    && (typeof body.append === 'function')
    && (Array.isArray(body._parts) || (typeof FormData !== 'undefined' && body instanceof FormData));
  if (isFormData) {
    delete headers['Content-Type'];
    delete headers['content-type'];
  } else if (hasBody && typeof body !== 'string') {
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }
    body = JSON.stringify(body);
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = config.timeout && controller
    ? setTimeout(() => controller.abort(), config.timeout)
    : null;
  try {
    if (typeof global.fetch !== 'function') {
      const error = new Error('Network unavailable');
      error.config = config;
      error.code = 'ERR_NETWORK';
      throw error;
    }
    const response = await global.fetch(url, {
      method,
      headers,
      body: hasBody ? body : undefined,
      signal: controller ? controller.signal : undefined,
    });
    const text = await response.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (e) {
      data = text;
    }
    const result = {
      data,
      status: response.status,
      statusText: response.statusText,
      headers: {},
      config,
    };
    if (response.status >= 200 && response.status < 300) return result;
    const error = new Error(`Request failed with status code ${response.status}`);
    error.config = config;
    error.response = result;
    error.code = 'ERR_BAD_RESPONSE';
    throw error;
  } catch (err) {
    if (err && (err.response || err.config)) throw err;
    const error = new Error(err?.name === 'AbortError' ? 'timeout of ' + config.timeout + 'ms exceeded' : (err?.message || 'Network Error'));
    error.config = config;
    error.code = err?.name === 'AbortError' ? 'ECONNABORTED' : 'ERR_NETWORK';
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

import AsyncStorage from '@react-native-async-storage/async-storage';

// Release builds talk only to the live server. Dev builds can still
// fall through to a LAN or emulator address when that server is down.
const PRODUCTION_API = Constants.expoConfig?.extra?.apiUrl || 'https://api.vymera.app/api';
const DEV_API_URLS = [
  Constants.expoConfig?.extra?.apiUrl,
  PRODUCTION_API,
  'http://10.0.2.2:5000/api',
  'http://localhost:5000/api',
].filter(Boolean);

export const API_URLS = __DEV__ ? [...new Set(DEV_API_URLS)] : [PRODUCTION_API];

const CACHE_KEY = '@api_base_url';
const PROBE_TIMEOUT = 2500;

let resolvedBaseUrl = null;
let resolving = null;

const healthUrl = (apiUrl) => apiUrl.replace(/\/api\/?$/, '') + '/health';

const probe = async (apiUrl) => {
  const res = await axios.get(healthUrl(apiUrl), { timeout: PROBE_TIMEOUT });
  return res.status === 200;
};

export const resolveApiBaseUrl = async (force = false) => {
  if (resolvedBaseUrl && !force) return resolvedBaseUrl;
  if (resolving && !force) return resolving;

  resolving = (async () => {
    try {
      const cached = await AsyncStorage.getItem(CACHE_KEY);
      const cachedOk = cached && (__DEV__ || cached.replace(/\/$/, '') === PRODUCTION_API);
      if (!force && cachedOk) {
        try {
          if (await probe(cached)) {
            resolvedBaseUrl = cached;
            api.defaults.baseURL = cached;
            return cached;
          }
        } catch (e) { /* cached URL unreachable */ }
      }

      for (const url of (cachedOk && !force
        ? [cached, ...API_URLS.filter((u) => u !== cached)]
        : API_URLS)) {
        try {
          if (await probe(url)) {
            resolvedBaseUrl = url;
            api.defaults.baseURL = url;
            AsyncStorage.setItem(CACHE_KEY, url).catch(() => {});
            return url;
          }
        } catch (e) { /* try next */ }
      }

      resolvedBaseUrl = API_URLS[0];
      api.defaults.baseURL = resolvedBaseUrl;
      return resolvedBaseUrl;
    } finally {
      resolving = null;
    }
  })();

  return resolving;
};

export const getSocketUrl = async () =>
  (await resolveApiBaseUrl()).replace(/\/api\/?$/, '');

const api = axios.create({
  baseURL: API_URLS[0],
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 10000,
});

// Resolve the best base URL as soon as the module loads.
resolveApiBaseUrl().catch(() => {});

// Request interceptor to add auth token
api.interceptors.request.use(
  async (config) => {
    const token = await getAuthToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

const isNetworkError = (error) =>
  error.code === 'ECONNREFUSED' ||
  error.code === 'ETIMEDOUT' ||
  error.code === 'ERR_NETWORK' ||
  error.code === 'ECONNABORTED' ||
  !error.response;

// Response interceptor for error handling with automatic base-URL failover
api.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    console.error('API Error:', error.message, error.config?.url);

    if (isNetworkError(error) && error.config && !error.config.__retried) {
      error.config.__retried = true;
      const base = await resolveApiBaseUrl(true);
      if (base && error.config.baseURL !== base) {
        error.config.baseURL = base;
        try {
          const retryResponse = await api.request(error.config);
          return retryResponse;
        } catch (retryError) {
          console.error('Retry after base-URL switch failed:', retryError.message);
        }
      }
      return Promise.reject(
        new Error('Unable to connect to server. Please check your internet connection and ensure the server is running.')
      );
    }

    if (error.response?.status === 401) {
      clearAuthToken();
    }

    const serverMessage = error.response?.data?.message || error.message;
    return Promise.reject(new Error(serverMessage));
  }
);

// Helper functions for token management
const getAuthToken = async () => {
  try {
    return await AsyncStorage.getItem('@auth_token');
  } catch (error) {
    return null;
  }
};

const clearAuthToken = async () => {
  try {
    await AsyncStorage.removeItem('@auth_token');
    await AsyncStorage.removeItem('@user_data');
  } catch (error) {
    console.error('Error clearing auth token:', error);
  }
};

export default api;
