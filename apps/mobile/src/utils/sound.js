// Small helpers for in-app sounds (message pops etc.) using expo-av.
import { Audio } from 'expo-av';
import { NativeModules, Platform, Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

let soundModuleReady = false;
const ensureAudioMode = async () => {
  if (soundModuleReady) return;
  try {
    await Audio.setAudioModeAsync({
      // Follow the silent switch / notification mute — do not blast over it.
      playsInSilentModeIOS: false,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
    soundModuleReady = true;
  } catch (e) {
    console.warn('setAudioModeAsync failed:', e.message);
  }
};

// Notification preferences (set from NotificationSettingsScreen).
// Defaults: everything on.
let notifPrefs = {
  msg_sound: true,
  msg_vibrate: true,
  msg_popup: true,
  // Privacy-first: hide message text on lock screen / banners by default.
  msg_preview: false,
  msg_hide_sender: false,
  call_ringtone: true,
};

export const setNotifPrefs = (prefs) => {
  notifPrefs = { ...notifPrefs, ...prefs };
};

export const getNotifPrefs = () => notifPrefs;

// Load persisted prefs once at startup.
(async () => {
  try {
    const loaded = {};
    for (const key of Object.keys(notifPrefs)) {
      const v = await AsyncStorage.getItem(`@notif_${key}`);
      if (v !== null) loaded[key] = v === 'true';
    }
    setNotifPrefs(loaded);
  } catch (e) {}
})();

// Preload the pop ONCE — creating a fresh Sound per message was slow
// (~100-300ms latency) and could silently fail on rapid messages.
let popSound = null;
let popLoading = null;
const ensurePopSound = async () => {
  if (popSound) return popSound;
  if (popLoading) return popLoading;
  popLoading = (async () => {
    try {
      await ensureAudioMode();
      const { sound } = await Audio.Sound.createAsync(
        require('../../assets/message-pop.wav'),
        { volume: 1.0 }
      );
      popSound = sound;
      return sound;
    } catch (e) {
      console.warn('pop preload failed:', e.message);
      return null;
    } finally {
      popLoading = null;
    }
  })();
  return popLoading;
};

// Warm the asset at startup so the very first message plays instantly.
ensurePopSound();

/** Android notification-stream volume 0..1; silent/vibrate → 0. iOS → 1. */
const readNotificationVolume = async () => {
  if (Platform.OS !== 'android') return 1;
  try {
    const ratio = await NativeModules.VymeraWake?.getNotificationVolume?.();
    if (typeof ratio === 'number' && Number.isFinite(ratio)) {
      return Math.min(1, Math.max(0, ratio));
    }
  } catch (e) {}
  return 1;
};

// Debounce rapid pops (socket + local send double-fire).
let lastPopAt = 0;
const POP_DEBOUNCE_MS = 450;

// Short "pop" when a message arrives or is sent.
export const playMessagePop = async () => {
  if (!notifPrefs.msg_sound) return;
  const now = Date.now();
  if (now - lastPopAt < POP_DEBOUNCE_MS) return;
  lastPopAt = now;
  try {
    const ratio = await readNotificationVolume();
    if (ratio <= 0) return;
    const sound = await ensurePopSound();
    if (sound) {
      try { await sound.setVolumeAsync(ratio); } catch (e) {}
      // replayAsync restarts instantly even if already playing.
      await sound.replayAsync();
    }
  } catch (e) {
    // Sound object can go stale (e.g. after reload) — recreate once.
    popSound = null;
    try {
      const ratio = await readNotificationVolume();
      if (ratio <= 0) return;
      const s = await ensurePopSound();
      try { await s?.setVolumeAsync(ratio); } catch (e3) {}
      await s?.replayAsync();
    } catch (e2) {
      console.warn('playMessagePop failed:', e2.message);
    }
  }
};

// Sound + vibration for an incoming message — respects user prefs.
export const notifyIncomingMessage = () => {
  // Double-pulse pattern reads clearly in the hand — a single 150ms
  // buzz was too easy to miss.
  if (notifPrefs.msg_vibrate) {
    try {
      Vibration.vibrate([0, 300, 120, 300]);
    } catch (e) {}
  }
  if (notifPrefs.msg_sound) playMessagePop();
};
