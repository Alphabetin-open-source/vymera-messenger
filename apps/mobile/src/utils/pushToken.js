import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { registerDevice } from '../services/userService';
import deviceService from '../services/deviceService';

const TOKEN_KEY = '@vymera_push_token';
const PROJECT_ID =
  Constants.easConfig?.projectId
  || Constants.expoConfig?.extra?.eas?.projectId
  || '661721ab-821b-4f1f-ac61-ed5571de7bc5';

export const getCachedPushToken = async () => {
  try {
    return (await AsyncStorage.getItem(TOKEN_KEY)) || '';
  } catch (e) {
    return '';
  }
};

const remember = async (token) => {
  if (!token) return;
  try { await AsyncStorage.setItem(TOKEN_KEY, token); } catch (e) {}
};

export const ensureNotificationChannels = async () => {
  if (Platform.OS !== 'android') return;
  // v4: PUBLIC lock-screen so OEM "hide sensitive / secret" modes still
  // show that a Vymera message arrived (title + New message).
  await Notifications.setNotificationChannelAsync('vymera-sys-msg-v5', {
    name: 'Messages',
    description: 'Chat messages (SMS-style)',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#00A66B',
    sound: 'default',
    showBadge: true,
    enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: true,
  });
  // Keep v3 so already-queued pushes still deliver.
  await Notifications.setNotificationChannelAsync('vymera-sys-msg-v3', {
    name: 'Messages (legacy)',
    description: 'Chat messages',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    sound: 'default',
    showBadge: true,
    enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync('vymera-missed-v1', {
    name: 'Missed calls',
    description: 'Missed voice and video calls',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: null,
    enableVibrate: false,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync('vymera-sys-call-v1', {
    name: 'Phone calls',
    description: 'Incoming voice and video calls',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 800, 400, 800],
    lightColor: '#1EBE5D',
    sound: 'default',
    enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: true,
  });
  // Keep legacy channel ids so older queued pushes still heads-up.
  await Notifications.setNotificationChannelAsync('vymera-messages-v2', {
    name: 'Messages',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync('vymera-calls', {
    name: 'Incoming calls',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    bypassDnd: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
};

/**
 * Obtain Expo and/or native device push tokens and register them with the API.
 * Locked-phone delivery cannot work without at least one token on the server.
 */
export const obtainAndRegisterPushToken = async () => {
  await ensureNotificationChannels();

  // Prefer continuing even if expo-device thinks this is an emulator —
  // release APKs on real phones occasionally mis-report.
  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      console.warn('Push permission not granted');
      return (await getCachedPushToken()) || null;
    }
  } catch (e) {
    console.warn('Push permission error:', e.message);
  }

  let expoToken = null;
  let nativeToken = null;

  for (let attempt = 0; attempt < 3 && !expoToken; attempt += 1) {
    try {
      const res = await Notifications.getExpoPushTokenAsync({ projectId: PROJECT_ID });
      expoToken = res?.data || null;
    } catch (e) {
      console.warn('Expo push token attempt failed:', e.message);
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }

  try {
    const device = await Notifications.getDevicePushTokenAsync();
    if (typeof device?.data === 'string' && device.data) nativeToken = device.data;
  } catch (e) {
    console.warn('Native push token unavailable:', e.message);
  }

  const primary = expoToken || nativeToken || (await getCachedPushToken()) || null;
  if (primary) await remember(primary);

  try {
    const info = await deviceService.getDeviceInfo();
    if (expoToken) {
      await registerDevice({
        deviceId: info.deviceId,
        deviceName: info.deviceName || Device.modelName || 'Phone',
        platform: info.platform || Platform.OS,
        deviceModel: info.model || Device.modelId,
        osVersion: info.osVersion || String(Platform.Version),
        appVersion: Constants.expoConfig?.version || info.appVersion || '1.0.0',
        pushToken: expoToken,
      });
    }
    if (nativeToken && nativeToken !== expoToken) {
      await registerDevice({
        deviceId: `${info.deviceId}-native`,
        deviceName: `${info.deviceName || Device.modelName || 'Phone'} (FCM)`,
        platform: info.platform || Platform.OS,
        deviceModel: info.model || Device.modelId,
        osVersion: info.osVersion || String(Platform.Version),
        appVersion: Constants.expoConfig?.version || info.appVersion || '1.0.0',
        pushToken: nativeToken,
      });
    }
    if (!expoToken && !nativeToken && primary) {
      await registerDevice({
        deviceId: info.deviceId,
        deviceName: info.deviceName || Device.modelName || 'Phone',
        platform: info.platform || Platform.OS,
        deviceModel: info.model || Device.modelId,
        osVersion: info.osVersion || String(Platform.Version),
        appVersion: Constants.expoConfig?.version || info.appVersion || '1.0.0',
        pushToken: primary,
      });
    }
  } catch (e) {
    console.warn('Push token register failed:', e.message);
  }

  return primary;
};
