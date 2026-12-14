import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState, NativeModules } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import io from 'socket.io-client';
import { useSelector } from 'react-redux';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSocketUrl, resolveApiBaseUrl } from '../services/api';
import { isDeviceLocked } from '../utils/wakeScreen';
import { store } from '../redux/store';
import { flushOutbox, updateMessageStatus, updateSingleMessageStatus } from '../redux/slices/chatSlice';
import { getCallSession } from '../utils/callSession';
import {
  startBackgroundService,
  stopBackgroundService,
} from '../utils/backgroundService';

const SocketContext = createContext();
let askedFullScreen = false;

export const useSocket = () => useContext(SocketContext);

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const { user } = useSelector((state) => state.auth);
  // Rooms must be re-joined after every reconnect — server-side room
  // membership is bound to the old socket id and is lost otherwise.
  const joinedChats = useRef(new Set());
  const joinedGroups = useRef(new Set());

  useEffect(() => {
    const sync = async (state) => {
      const locked = state !== 'active' || await isDeviceLocked();
      NativeModules.VymeraWake?.setAppVisible?.(!locked && state === 'active');
    };
    sync(AppState.currentState);
    const sub = AppState.addEventListener('change', sync);
    const lockWatch = setInterval(() => sync(AppState.currentState), 2000);
    return () => {
      sub.remove();
      clearInterval(lockWatch);
    };
  }, []);

  useEffect(() => {
    let socketInstance;

    const connectSocket = async () => {
      try {
        const token = await AsyncStorage.getItem('@auth_token');
        if (!token || !user) return;
        try {
          const apiBase = await resolveApiBaseUrl();
          NativeModules.VymeraWake?.rememberSession?.(apiBase, token);
          AsyncStorage.multiGet(['@notif_msg_preview', '@notif_msg_hide_sender'])
            .then((rows) => {
              const map = Object.fromEntries(rows);
              // Privacy-first defaults when unset.
              const preview = map['@notif_msg_preview'] === 'true';
              const hideSender = map['@notif_msg_hide_sender'] === 'true';
              NativeModules.VymeraWake?.rememberNotifPrivacy?.(preview, hideSender);
            })
            .catch(() => {
              NativeModules.VymeraWake?.rememberNotifPrivacy?.(false, false);
            });
        } catch (e) {}

        const SOCKET_URL = await getSocketUrl();
        console.log('Socket connecting to:', SOCKET_URL);

        socketInstance = io(SOCKET_URL, {
          auth: { token },
          transports: ['websocket', 'polling'],
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 5000,
          timeout: 8000,
        });

        socketInstance.on('connect', () => {
          console.log('Socket connected');
          setIsConnected(true);
          // Quiet alert polls when backgrounded OR locked — never sticky shade.
          // Closed-app delivery also uses Expo / FCM high-priority push.
          isDeviceLocked().then((locked) => {
            if (locked || AppState.currentState !== 'active') {
              startBackgroundService();
              try { NativeModules.VymeraWake?.setAppVisible?.(false); } catch (e) {}
            } else {
              try { NativeModules.VymeraWake?.setAppVisible?.(true); } catch (e) {}
            }
          }).catch(() => {
            if (AppState.currentState !== 'active') startBackgroundService();
          });
          // Do NOT auto-open battery-saver / unrestricted-apps dialogs on
          // connect — that caused "high battery usage" / battery-saver
          // recommendation popups. Users can enable them under
          // Profile → Notifications if delivery is weak.
          if (!askedFullScreen) {
            askedFullScreen = true;
            // Only request FSI permission once; never spam battery dialogs.
            try { NativeModules.VymeraWake?.requestFullScreenIntent?.(); } catch (e) {}
          }

          // Authenticate with user ID
          const userId = user._id || user.id;
          socketInstance.emit('authenticate', { userId, token });

          // Re-join rooms — without this, reconnects silently stop
          // chat-room events (a real cause of "needs refresh" bugs).
          joinedChats.current.forEach((id) =>
            socketInstance.emit('join-chat', { chatId: id })
          );
          joinedGroups.current.forEach((id) =>
            socketInstance.emit('join-group', { groupId: id })
          );
          const activeCall = getCallSession();
          if (activeCall?.callId) {
            socketInstance.emit('join-call', { callId: activeCall.callId });
          }
        });

        socketInstance.on('disconnect', () => {
          console.log('Socket disconnected');
          setIsConnected(false);
        });

        // Global delivery/read ticks — ChatScreen alone was missing these
        // when the sender was on the chat list or another screen.
        socketInstance.on('message-delivered', (data) => {
          if (!data?.messageId) return;
          store.dispatch(updateSingleMessageStatus({
            messageId: data.messageId,
            status: data.status || 'delivered',
          }));
        });
        socketInstance.on('messages-read', (data) => {
          if (!data?.chatId) return;
          store.dispatch(updateMessageStatus({
            chatId: data.chatId,
            status: 'read',
            userId: data.userId,
          }));
        });

        socketInstance.on('authenticated', async (data) => {
          if (data.success) {
            console.log('Socket authenticated');
            let locked = false;
            try { locked = await isDeviceLocked(); } catch (e) {}
            socketInstance.emit('presence', {
              active: AppState.currentState === 'active' && !locked,
            });
            socketInstance.emit('heartbeat');
            const activeCall = getCallSession();
            if (activeCall?.callId) {
              socketInstance.emit('join-call', { callId: activeCall.callId });
            }
            store.dispatch(flushOutbox());
          } else if (data?.message && /logged out/i.test(String(data.message))) {
            try {
              const { logoutAsync } = require('../redux/slices/authSlice');
              store.dispatch(logoutAsync({ skipServer: true }));
            } catch (e) {}
          }
        });

        socketInstance.on('force-logout', () => {
          try {
            const { logoutAsync } = require('../redux/slices/authSlice');
            store.dispatch(logoutAsync({ skipServer: true }));
          } catch (e) {}
        });

        socketInstance.on('connect_error', (error) => {
          console.error('Socket connection error:', error);
          // Don't crash the app if socket fails
        });

        setSocket(socketInstance);
      } catch (error) {
        console.error('Failed to connect socket:', error);
        // Don't crash the app if socket connection fails
      }
    };

    connectSocket();

    // When the app returns to the foreground, make sure the socket is
    // reconnected so messages/calls/resume events flow again.
    // Slower heartbeat when backgrounded — 4s forever drained battery and
    // triggered OEM "high battery usage" warnings.
    // Keep heartbeats ≤15s even backgrounded so server STALE_MS (~45s) still
    // sees the socket — otherwise delivered/read ticks freeze while locked.
    let beatMs = AppState.currentState === 'active' ? 10000 : 15000;
    let beat = setInterval(async () => {
      if (!socketInstance?.connected) return;
      const locked = await isDeviceLocked();
      const active = AppState.currentState === 'active' && !locked;
      socketInstance.emit('heartbeat');
      socketInstance.emit('presence', { active });
    }, beatMs);
    const resetBeat = (state) => {
      clearInterval(beat);
      beatMs = state === 'active' ? 10000 : 15000;
      beat = setInterval(async () => {
        if (!socketInstance?.connected) return;
        const locked = await isDeviceLocked();
        const active = AppState.currentState === 'active' && !locked;
        socketInstance.emit('heartbeat');
        socketInstance.emit('presence', { active });
      }, beatMs);
    };

    const armLockFallback = async () => {
      // Locked phone must keep AlertPoll even if AppState says "active"
      // (common on Xiaomi/Oppo/Vivo) — otherwise lock-screen msgs/calls die.
      const locked = await isDeviceLocked();
      if (locked || AppState.currentState !== 'active') {
        startBackgroundService();
        try { NativeModules.VymeraWake?.setAppVisible?.(false); } catch (e) {}
        return true;
      }
      try { NativeModules.VymeraWake?.setAppVisible?.(true); } catch (e) {}
      stopBackgroundService();
      return false;
    };

    const appStateSub = AppState.addEventListener('change', async (state) => {
      if (!socketInstance) return;
      resetBeat(state);
      const locked = await armLockFallback();
      if (state === 'active' && !locked) {
        if (!socketInstance.connected) socketInstance.connect();
        store.dispatch(flushOutbox());
      } else if (!socketInstance.connected) {
        socketInstance.connect();
      }
      if (socketInstance.connected) {
        socketInstance.emit('presence', { active: state === 'active' && !locked });
      }
    });

    // While the screen is locked, re-arm poll often so OEM Doze
    // cannot leave us without a next alarm (SCREEN_OFF receiver also arms).
    const lockWatch = setInterval(async () => {
      try {
        if (await isDeviceLocked()) {
          startBackgroundService();
          NativeModules.VymeraWake?.setAppVisible?.(false);
        }
      } catch (e) {}
    }, 10000);

    // Doze/battery-saver can kill the socket without an AppState change.
    // When connectivity returns, force a reconnect so missed-message
    // windows stay near zero.
    const netInfoSub = NetInfo.addEventListener((state) => {
      if (state.isConnected && socketInstance && !socketInstance.connected) {
        socketInstance.connect();
      }
      if (state.isConnected) store.dispatch(flushOutbox());
    });

    return () => {
      clearInterval(beat);
      clearInterval(lockWatch);
      appStateSub.remove();
      netInfoSub();
      if (socketInstance) {
        socketInstance.disconnect();
      }
      stopBackgroundService();
    };
  }, [user]);

  const joinChat = (chatId) => {
    joinedChats.current.add(chatId);
    if (socket) {
      socket.emit('join-chat', { chatId });
    }
  };

  const leaveChat = (chatId) => {
    joinedChats.current.delete(chatId);
    if (socket) {
      socket.emit('leave-chat', { chatId });
    }
  };

  const sendMessage = (data) => {
    if (socket) {
      socket.emit('send-message', data);
    }
  };

  const sendTyping = (chatId, isTyping) => {
    if (socket) {
      socket.emit('typing', { chatId, isTyping });
    }
  };

  const markRead = (chatId) => {
    if (socket) {
      socket.emit('mark-read', { chatId });
    }
  };

  const joinGroup = (groupId) => {
    joinedGroups.current.add(groupId);
    if (socket) {
      socket.emit('join-group', { groupId });
    }
  };

  const sendGroupMessage = (data) => {
    if (socket) {
      socket.emit('send-group-message', data);
    }
  };

  const initiateCall = (data) => {
    if (socket) {
      socket.emit('initiate-call', data);
    }
  };

  const answerCall = (data) => {
    if (socket) {
      socket.emit('answer-call', data);
    }
  };

  const rejectCall = (data) => {
    if (socket) {
      socket.emit('reject-call', data);
    }
  };

  const endCall = (data) => {
    if (socket) {
      socket.emit('end-call', data);
    }
  };

  const sendWebRTCSignal = (data) => {
    if (socket) {
      socket.emit('webrtc-signal', data);
    }
  };

  const value = {
    socket,
    isConnected,
    joinChat,
    leaveChat,
    sendMessage,
    sendTyping,
    markRead,
    joinGroup,
    sendGroupMessage,
    initiateCall,
    answerCall,
    rejectCall,
    endCall,
    sendWebRTCSignal,
  };

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
};
