import React, { createContext, useContext, useEffect, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { useSelector } from 'react-redux';
import { getNotifPrefs } from '../utils/sound';
import { obtainAndRegisterPushToken, getCachedPushToken } from '../utils/pushToken';
import { isDeviceLocked } from '../utils/wakeScreen';
import { showMessageNotification } from '../utils/backgroundService';
import { wasCallEnded, isStaleCallInvite, markCallEnded } from '../utils/activeCall';
import { openConversation } from '../navigation/navigationRef';

const NotificationContext = createContext();

// WhatsApp-style: banners only for real incoming events.
// App open + unlocked → suppress Expo shade (socket UI owns the event).
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const prefs = getNotifPrefs();
    const data = notification?.request?.content?.data || {};
    const isIncoming = data?.type === 'incoming-call';
    const isCall = isIncoming
      || data?.type === 'missed-call'
      || String(notification?.request?.content?.channelId || '').includes('call');
    if (isIncoming && (wasCallEnded(data.callId) || isStaleCallInvite(data.createdAt))) {
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
      };
    }
    let locked = false;
    try { locked = await isDeviceLocked(); } catch (e) {}
    if (AppState.currentState === 'active' && !locked && data?.type !== 'missed-call') {
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
      };
    }
    return {
      shouldShowAlert: isCall ? true : prefs.msg_popup !== false,
      shouldPlaySound: isCall ? prefs.call_ringtone !== false : prefs.msg_sound !== false,
      shouldSetBadge: true,
      shouldShowBanner: isCall ? true : prefs.msg_popup !== false,
      shouldShowList: true,
    };
  },
});

export const useNotification = () => useContext(NotificationContext);

const handleRemotePayload = async (data) => {
  if (!data || typeof data !== 'object') return;
  let locked = false;
  try { locked = await isDeviceLocked(); } catch (e) {}
  const appOpen = AppState.currentState === 'active' && !locked;

    if (data.type === 'incoming-call') {
    if (wasCallEnded(data.callId) || isStaleCallInvite(data.createdAt)) {
      markCallEnded(data.callId);
      return;
    }
    // One full-screen call UI. Do not also raise a heads-up card.
    try {
      const { dismissIncomingCallAlert, openIncomingScreen } = require('../utils/wakeScreen');
      dismissIncomingCallAlert(data.callId);
      if (!appOpen) {
        openIncomingScreen(
          data.callId,
          data.callerId,
          data.callerName || 'Incoming call',
          data.callType || 'audio',
        );
      }
    } catch (e) {}
    return;
  }
  if (
    data.type === 'new-message'
    || data.type === 'group-message'
    || data.type === 'channel-post'
    || data.chatId
    || data.groupId
    || data.channelId
  ) {
    // App open: MessageSoundListener owns sound; no dual system shade.
    if (appOpen) return;
    const prefs = getNotifPrefs();
    if (prefs.msg_popup === false) return;
    const kind = data.type === 'channel-post' || data.channelId
      ? 'channel'
      : (data.type === 'group-message' || (data.groupId && !data.chatId))
        ? 'group'
        : 'chat';
    const targetId = kind === 'channel'
      ? (data.channelId || '')
      : kind === 'group'
        ? (data.groupId || '')
        : (data.chatId || '');
    showMessageNotification(
      prefs.msg_hide_sender ? 'Vymera' : (data.title || 'Vymera'),
      prefs.msg_preview ? (data.body || 'New message') : 'New message',
      targetId,
      {
        sound: prefs.msg_sound !== false,
        vibrate: prefs.msg_vibrate !== false,
        kind,
        groupId: data.groupId,
        channelId: data.channelId,
      },
    );
  }
};

export const NotificationProvider = ({ children }) => {
  const [expoPushToken, setExpoPushToken] = useState('');
  const { user } = useSelector((state) => state.auth);

  useEffect(() => {
    getCachedPushToken().then((t) => { if (t) setExpoPushToken(t); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    const run = async () => {
      const token = await obtainAndRegisterPushToken();
      if (!cancelled && token) setExpoPushToken(token);
    };
    run();
    const t1 = setTimeout(run, 3000);
    const t2 = setTimeout(run, 12000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      cancelled = true;
      clearTimeout(t1);
      clearTimeout(t2);
      sub.remove();
    };
  }, [user]);

  // When a push actually arrives (Expo/FCM), wake the call UI even if JS
  // was frozen — this is the WhatsApp-style bridge from push → FSI.
  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification?.request?.content?.data || {};
      handleRemotePayload({
        ...data,
        title: notification?.request?.content?.title,
        body: notification?.request?.content?.body,
      });
    });
    const response = Notifications.addNotificationResponseReceivedListener((resp) => {
      const data = resp?.notification?.request?.content?.data || {};
      // User tapped the shade — open the target chat/group/channel.
      if (data?.type !== 'incoming-call') {
        openConversation(data);
      }
      handleRemotePayload(data);
    });
    Notifications.getLastNotificationResponseAsync?.()
      .then((resp) => {
        const data = resp?.notification?.request?.content?.data || {};
        if (data && (data.chatId || data.groupId || data.channelId) && data.type !== 'incoming-call') {
          openConversation(data);
        }
      })
      .catch(() => {});
    return () => {
      received.remove();
      response.remove();
    };
  }, []);

  const sendPushNotification = async (message) => {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: message.title || 'Vymera',
        body: message.body,
        data: message.data,
        ...(Platform.OS === 'android' ? { channelId: message.channelId || 'vymera-sys-msg-v5' } : {}),
      },
      trigger: null,
    });
  };

  return (
    <NotificationContext.Provider value={{ expoPushToken, sendPushNotification }}>
      {children}
    </NotificationContext.Provider>
  );
};
