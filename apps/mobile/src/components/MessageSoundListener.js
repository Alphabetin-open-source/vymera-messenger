import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import * as Notifications from 'expo-notifications';
import { useSocket } from '../context/SocketContext';
import { notifyIncomingMessage, getNotifPrefs } from '../utils/sound';
import { getActiveChat } from '../utils/activeChat';
import { wakeScreen } from '../utils/wakeScreen';
import { showMessageNotification } from '../utils/backgroundService';
import { openMessage } from '../utils/e2ee';
import { previewTextOf } from '../utils/messagePreview';
import { rememberMessages } from '../utils/messageCache';
import { applyPrivacy, setPresence } from '../redux/slices/chatSlice';

// Global listener: plays a sound + vibration whenever a message arrives
// from someone else. If the message is for a different chat (or no chat
// is open), it also posts a heads-up notification like WhatsApp does.
const MessageSoundListener = () => {
  const socket = useSocket();
  const socketInstance = socket?.socket;
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const chats = useSelector((state) => state.chat.chats);
  const myId = user?._id || user?.id;
  const recentSoundIds = useRef(new Set());

  useEffect(() => {
    if (!socketInstance) return;

    const markSoundPlayed = (id) => {
      if (!id) return false;
      const key = String(id);
      if (recentSoundIds.current.has(key)) return true;
      recentSoundIds.current.add(key);
      setTimeout(() => recentSoundIds.current.delete(key), 8000);
      return false;
    };

    const handleIncoming = async (data, chatKey) => {
      const msg = await openMessage(data?.message || {}, myId);
      const senderId = msg?.sender?._id || msg?.senderId || msg?.sender?.id;
      if (!senderId || senderId === myId) return;

      const conversationId = data?.[chatKey];
      if (msg._id && conversationId) {
        if (chatKey === 'groupId') {
          dispatch({ type: 'group/addGroupMessage', payload: { groupId: conversationId, message: msg } });
          if (!msg.locked) {
            await rememberMessages(conversationId, [msg]).catch(() => {});
            socketInstance.emit('group-message-ack', { messageId: msg._id });
          }
        } else {
          dispatch({ type: 'chat/addMessage', payload: { chatId: conversationId, message: msg } });
          if (!msg.locked) {
            await rememberMessages(conversationId, [msg]).catch(() => {});
            socketInstance.emit('message-ack', { messageId: msg._id });
          }
        }
      }

      // Call-log rows are not chat popups — the call UI / missed-call
      // notification already covered that event (WhatsApp behaviour).
      if (msg.messageType === 'call') return;

      const seenPayload = chatKey === 'groupId'
        ? { groupId: conversationId }
        : { chatId: conversationId };
      const clearQueuedAlert = (messageId) => {
        try {
          socketInstance.emit('alerts-seen', {
            ...seenPayload,
            ...(messageId ? { messageId } : {}),
          });
        } catch (e) {}
      };

      const muted = (chats || []).some((c) => (c._id || c.id) === conversationId && c.isMuted);
      const alreadyHeard = markSoundPlayed(msg._id || `${conversationId}:${msg.createdAt || ''}:${senderId}`);
      if (!muted && !alreadyHeard) notifyIncomingMessage();
      // Only suppress the popup when the user is ACTUALLY looking at
      // that chat — a stale activeChat while the screen is locked or
      // the app is backgrounded must still notify + wake the screen.
      // Locked screen must still notify even if AppState stayed "active".
      let locked = false;
      try {
        const { isDeviceLocked } = require('../utils/wakeScreen');
        locked = await isDeviceLocked();
      } catch (e) {}
      const isForeground = AppState.currentState === 'active' && !locked;
      // App open: the message is already on screen or in the chat list.
      // Drop the queued copy so it cannot notify again after the phone locks.
      if (isForeground) {
        if (conversationId && conversationId === getActiveChat()) clearQueuedAlert();
        return;
      }
      if (muted) return;

      const prefs = getNotifPrefs();
      if (!prefs.msg_popup) return;

      wakeScreen(15);
      try {
        const { NativeModules } = require('react-native');
        NativeModules.VymeraWake?.startConnectionService?.();
      } catch (e) {}

      const chatRow = (chats || []).find((c) => (c._id || c.id) === conversationId);
      const peer = chatRow?.participants?.find((p) => (p._id || p.id) !== myId);
      const senderName = prefs.msg_hide_sender
        ? 'Vymera'
        : (msg?.sender?.fullName
          || peer?.fullName
          || msg?.sender?.username
          || 'Vymera');
      const body = prefs.msg_preview ? previewTextOf(msg) : 'New message';

      const isGroup = chatKey === 'groupId';
      // Lock / background: one native MessagingStyle heads-up only.
      if (showMessageNotification(senderName, body, conversationId, {
        sound: prefs.msg_sound !== false,
        vibrate: prefs.msg_vibrate !== false,
        kind: isGroup ? 'group' : 'chat',
        groupId: isGroup ? conversationId : undefined,
      })) {
        clearQueuedAlert(msg._id);
        return;
      }
      clearQueuedAlert(msg._id);

      Notifications.scheduleNotificationAsync({
        content: {
          title: senderName,
          body,
          subtitle: isGroup ? 'Group message' : undefined,
          sound: prefs.msg_sound ? 'default' : undefined,
          channelId: 'vymera-sys-msg-v5',
          priority: Notifications.AndroidNotificationPriority.MAX,
          categoryIdentifier: 'message',
          data: isGroup
            ? { type: 'group-message', groupId: conversationId }
            : { type: 'new-message', chatId: conversationId },
        },
        trigger: null,
      }).catch((e) => console.warn('notify failed:', e.message));
    };

    const onNewMessage = (data) => handleIncoming(data, 'chatId');
    const onNewGroupMessage = (data) => handleIncoming(data, 'groupId');
    const onChannelPost = async (data) => {
      if (!data?.channelId) return;
      let locked = false;
      try {
        const { isDeviceLocked } = require('../utils/wakeScreen');
        locked = await isDeviceLocked();
      } catch (e) {}
      const isForeground = AppState.currentState === 'active' && !locked;
      const postId = data.post?._id || data.post?.id || data.postId;
      const alreadyHeard = markSoundPlayed(postId || `ch:${data.channelId}:${data.post?.createdAt || Date.now()}`);
      if (!alreadyHeard) notifyIncomingMessage();
      if (isForeground) {
        if (data.channelId === getActiveChat()) {
          try { socketInstance.emit('alerts-seen', { channelId: data.channelId }); } catch (e) {}
        }
        return;
      }
      const prefs = getNotifPrefs();
      if (!prefs.msg_popup) return;
      const title = data.channelName || 'Channel';
      const type = data.post?.postType || 'text';
      const typeLabel = {
        image: '📷 Photo', video: '🎬 Video', audio: '🎤 Audio',
        document: '📄 Document', location: '📍 Location', poll: '📊 Poll',
        contact: '👤 Contact',
      }[type];
      const body = prefs.msg_preview
        ? (typeLabel || String(data.post?.content || 'New update').slice(0, 120))
        : 'New update';
      wakeScreen(15);
      const clearChannelAlert = () => {
        try { socketInstance.emit('alerts-seen', { channelId: data.channelId }); } catch (e) {}
      };
      if (showMessageNotification(title, body, data.channelId, {
        sound: prefs.msg_sound !== false,
        vibrate: prefs.msg_vibrate !== false,
        kind: 'channel',
        channelId: data.channelId,
      })) {
        clearChannelAlert();
        return;
      }
      clearChannelAlert();
      Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: prefs.msg_sound ? 'default' : undefined,
          channelId: 'vymera-sys-msg-v5',
          data: { type: 'channel-post', channelId: data.channelId },
        },
        trigger: null,
      }).catch(() => {});
    };

    const onOnline = ({ userId }) => {
      if (userId) dispatch(setPresence({ userId, online: true }));
    };
    const onOffline = ({ userId, lastSeen, hidden }) => {
      if (userId) dispatch(setPresence({ userId, online: false, lastSeen, hidden }));
    };
    const onPrivacy = (data) => {
      if (data?.userId) dispatch(applyPrivacy(data));
    };

    socketInstance.on('new-message', onNewMessage);
    socketInstance.on('new-group-message', onNewGroupMessage);
    socketInstance.on('channel-post', onChannelPost);
    socketInstance.on('user-online', onOnline);
    socketInstance.on('user-offline', onOffline);
    socketInstance.on('privacy-updated', onPrivacy);
    return () => {
      socketInstance.off('new-message', onNewMessage);
      socketInstance.off('new-group-message', onNewGroupMessage);
      socketInstance.off('channel-post', onChannelPost);
      socketInstance.off('user-online', onOnline);
      socketInstance.off('user-offline', onOffline);
      socketInstance.off('privacy-updated', onPrivacy);
    };
  }, [socketInstance, myId, chats]);

  return null;
};

export default MessageSoundListener;
