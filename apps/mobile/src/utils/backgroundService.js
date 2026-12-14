import { NativeModules, Platform } from 'react-native';

const mod = NativeModules.VymeraWake;

/**
 * Locked-phone fallback = quiet AlertPollReceiver only.
 * Do NOT run react-native-background-actions here — that FGS showed a
 * persistent Vymera logo card and triggered Android "high battery usage"
 * / battery-saver recommendations.
 */
export const startBackgroundService = async () => {
  if (Platform.OS !== 'android' || !mod?.startConnectionService) return;
  try {
    mod.startConnectionService();
  } catch (e) {
    console.warn('alert poll schedule failed:', e.message);
  }
};

export const stopBackgroundService = async () => {
  if (Platform.OS !== 'android') return;
  // Keep AlertPoll armed while backgrounded; only mark app visible when
  // the foreground path calls setAppVisible(true) itself.
  try {
    // Stop any leftover BackgroundActions FGS from older builds.
    const BackgroundService = (() => {
      try { return require('react-native-background-actions').default; } catch (e) { return null; }
    })();
    if (BackgroundService?.isRunning?.()) await BackgroundService.stop();
  } catch (e) {}
};

export const dismissMessageNotification = (chatId) => {
  try {
    if (Platform.OS === 'android' && mod?.dismissMessageNotification && chatId) {
      mod.dismissMessageNotification(String(chatId));
    }
  } catch (e) {}
};

export const showMessageNotification = (title, body, chatId, options = {}) => {
  try {
    if (Platform.OS === 'android') {
      const kind = options.kind || (options.groupId ? 'group' : options.channelId ? 'channel' : 'chat');
      const targetId = chatId || options.groupId || options.channelId || '';
      if (mod?.showMessageNotificationTyped) {
        mod.showMessageNotificationTyped(
          title || 'Vymera',
          body || 'New message',
          targetId,
          options.sound !== false,
          options.vibrate !== false,
          kind,
        );
        return true;
      }
      if (mod?.showMessageNotification) {
        mod.showMessageNotification(
          title || 'Vymera',
          body || 'New message',
          targetId,
          options.sound !== false,
          options.vibrate !== false,
        );
        return true;
      }
    }
  } catch (e) {}
  return false;
};

/** Tear down every call shade card / FGS (logo leftover after hang-up). */
export const clearAllCallNotifications = (callId) => {
  try {
    if (Platform.OS !== 'android') return;
    mod?.stopCallForeground?.();
    mod?.dismissIncomingCall?.(callId || 'call');
    mod?.clearPendingCall?.();
    mod?.clearAllCallUi?.();
  } catch (e) {}
};
