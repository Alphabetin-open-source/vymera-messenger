import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  Dimensions,
  StatusBar,
  Animated,
  Modal,
  TextInput,
  NativeModules,
  DeviceEventEmitter,
} from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import { useSocket } from '../../context/SocketContext';
import { createChatAsync, sendMessageAsync } from '../../redux/slices/chatSlice';
import { answerCall, rejectCall } from '../../services/callService';
import * as Notifications from 'expo-notifications';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { getActiveCall, markCallEnded, setActiveCall, setIncomingAnswer } from '../../utils/activeCall';
import {
  wakeScreen,
  dismissIncomingCallAlert,
  releaseWake,
  leaveLockScreen,
} from '../../utils/wakeScreen';
import { clearCallSession } from '../../utils/callSession';
import { getNotifPrefs } from '../../utils/sound';
import { returnHome } from '../../utils/returnHome';
import webrtcService from '../../services/webrtcService';

// react-native-incall-manager is lazy-loaded so a missing native module
// can never crash the app.
const loadInCallManager = () => {
  try {
    return require('react-native-incall-manager').default;
  } catch (e) {
    console.warn('InCallManager unavailable:', e.message);
    return null;
  }
};

const { width, height } = Dimensions.get('window');

const IncomingCallScreen = ({ route, navigation }) => {
  const insets = useSafeAreaInsets();
  const { callId, callerId, callerName, callerAvatar, callType } = route.params;
  const [isRinging, setIsRinging] = useState(true);
  const [pulseAnim] = useState(new Animated.Value(1));
  const [showMsgOptions, setShowMsgOptions] = useState(false);
  const [customMsg, setCustomMsg] = useState('');

  const { user } = useSelector((state) => state.auth);
  const socket = useSocket();
  const dispatch = useDispatch();
  const answeringRef = useRef(false);
  const silencedRef = useRef(false);
  const socketRef = useRef(socket);
  socketRef.current = socket;

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('vymera-silence-ring', () => {
      silencedRef.current = true;
      try { loadInCallManager()?.stopRingtone(); } catch (e) {}
      try { NativeModules.VymeraWake?.stopIncomingRing?.(); } catch (e) {}
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    // While ringing, mark the line as busy so a second incoming call
    // gets an auto "busy" reject instead of ringing over this screen.
    setActiveCall(`ringing:${callId}`);

    // Start ringing animation
    const pulseAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.2,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        }),
      ])
    );
    pulseAnimation.start();
    if (route.params?.autoAnswer) {
      // Still ping ringing once so the caller leaves "Calling..." promptly.
      try {
        socketRef.current?.socket?.emit('call-ringing', { callId, userId: callerId });
      } catch (e) {}
      handleAcceptCall();
      return () => {
        pulseAnimation.stop();
      };
    }

    // Wake the screen and keep it on while the call is ringing.
    // turnScreenOn is retried — on some devices the first call lands
    // before the activity has resumed over the lock screen.
    const icm = loadInCallManager();
    try {
      icm?.turnScreenOn();
      icm?.setKeepScreenOn(true);
      if (getNotifPrefs().call_ringtone !== false) {
        NativeModules.VymeraWake?.startIncomingRing?.();
      }
    } catch (e) {
      console.warn('startRingtone failed:', e.message);
    }
    // Full-screen call is the UI. Drop any heads-up that arrived with it.
    dismissIncomingCallAlert(callId);
    const dropShade = setTimeout(() => {
      if (silencedRef.current) return;
      dismissIncomingCallAlert(callId);
    }, 700);
    // Native wake lock — actually turns the display on over the lock
    // screen (incall-manager alone only restores window brightness).
    // Re-fire every 6s while ringing: some OEMs (Xiaomi/Oppo/Vivo)
    // ignore a one-shot wake but honour a repeated one.
    wakeScreen(30);
    const tellCallerRinging = () => {
      socketRef.current?.socket?.emit('call-ringing', { callId, userId: callerId });
    };
    tellCallerRinging();
    const ringPing = setInterval(tellCallerRinging, 1500);
    // Open the mic while the phone is still ringing, so Answer does not
    // wait. WhatsApp does this; there is no multi-second timer.
    webrtcService.holdSignals = true;
    webrtcService.setup({
      video: callType === 'video',
      sendSignal: (signal) => {
        socketRef.current?.sendWebRTCSignal({ callId, userId: callerId, signal });
      },
    }).catch(() => {});
    const wakeRetry = setInterval(() => {
      if (silencedRef.current) return;
      wakeScreen(30);
      try { loadInCallManager()?.turnScreenOn(); } catch (e) {}
    }, 6000);

    // If the caller hangs up before we answer, dismiss and post a
    // "Missed call" notification.
    const socketInstance = socket?.socket;
    const onEnded = (data) => {
      if (data?.callId !== callId) return;
      markCallEnded(callId);
      NativeModules.VymeraWake?.clearPendingCall?.();
    try { loadInCallManager()?.stopRingtone(); } catch (e) {}
    try { NativeModules.VymeraWake?.stopIncomingRing?.(); } catch (e) {}
    dismissIncomingCallAlert(callId);
    releaseWake();
    clearCallSession();
    leaveLockScreen();
    Notifications.scheduleNotificationAsync({
        content: {
          title: callType === 'video' ? 'Missed video call' : 'Missed voice call',
          body: callerName || 'Unknown',
          sound: 'default',
          channelId: 'vymera-missed-v1',
          categoryIdentifier: 'missed',
          data: { type: 'missed-call', callerId, callId },
        },
        trigger: null,
      }).catch(() => {});
      returnHome(navigation);
    };
    socketInstance?.on('call-ended', onEnded);
    socketInstance?.on('call-rejected', onEnded);

    // Hard stop: if caller hung up / timed out and the event was missed,
    // never leave this screen ringing for minutes.
    const RING_LIMIT_MS = 45000;
    const ringDeadline = setTimeout(() => {
      if (answeringRef.current) return;
      onEnded({ callId });
    }, RING_LIMIT_MS);
    const statusPoll = setInterval(async () => {
      if (answeringRef.current) return;
      try {
        const { getCall } = require('../../services/callService');
        const res = await getCall(callId);
        const st = String(res?.call?.status || '').toLowerCase();
        if (st && !['initiated', 'ringing'].includes(st)) {
          onEnded({ callId });
        }
      } catch (e) {}
    }, 2500);

    return () => {
      pulseAnimation.stop();
      clearInterval(wakeRetry);
      clearInterval(ringPing);
      clearTimeout(ringDeadline);
      clearTimeout(dropShade);
      clearInterval(statusPoll);
      try { NativeModules.VymeraWake?.stopIncomingRing?.(); } catch (e) {}
      if (!answeringRef.current) webrtcService.close();
      socketInstance?.off('call-ended', onEnded);
      socketInstance?.off('call-rejected', onEnded);
      // The Call screen re-sets its own marker on mount — only clear
      // ours if no call was accepted.
      if (getActiveCall() === `ringing:${callId}`) setActiveCall(null);
      dismissIncomingCallAlert(callId);
      releaseWake();
      try {
        const m = loadInCallManager();
        m?.stopRingtone();
        m?.setKeepScreenOn(false);
      } catch (e) {}
    };
  }, []);

  const handleAcceptCall = async () => {
    if (answeringRef.current) return;
    answeringRef.current = true;
    setIsRinging(false);
    NativeModules.VymeraWake?.clearPendingCall?.();
    try { loadInCallManager()?.stopRingtone(); } catch (e) {}
    try { NativeModules.VymeraWake?.stopIncomingRing?.(); } catch (e) {}

    try {
      // Instant connect (WhatsApp-style): signal + open Call UI first,
      // REST answer runs in parallel so we never wait on the network.
      socketRef.current?.answerCall({ callId, userId: callerId });
      answerCall(callId).catch((e) =>
        console.warn('answerCall REST failed:', e.message)
      );

      if (route.params?.conference) {
        navigation.replace('GroupCall', {
          callId,
          callType,
          groupName: route.params.groupName || callerName || 'Group call',
          endsAt: route.params.endsAt,
        });
        return;
      }
      navigation.replace('Call', {
        callId,
        peerId: callerId,
        peerName: callerName,
        peerAvatar: callerAvatar,
        callType,
        isCaller: false,
      });
    } catch (error) {
      console.error('Failed to accept call:', error);
      answeringRef.current = false;
      returnHome(navigation);
    }
  };

  useEffect(() => {
    setIncomingAnswer(() => { handleAcceptCall(); });
    return () => setIncomingAnswer(null);
  }, []);

  useEffect(() => {
    if (route.params?.autoAnswer) handleAcceptCall();
  }, [route.params?.answerNonce]);

  const handleRejectCall = async () => {
    setIsRinging(false);
    markCallEnded(callId);
    NativeModules.VymeraWake?.clearPendingCall?.();
    try { loadInCallManager()?.stopRingtone(); } catch (e) {}
    try { NativeModules.VymeraWake?.stopIncomingRing?.(); } catch (e) {}
    dismissIncomingCallAlert(callId);
    clearCallSession();
    leaveLockScreen();

    try {
      await rejectCall(callId).catch((e) =>
        console.warn('rejectCall REST failed:', e.message)
      );
      socket?.rejectCall({ callId, userId: callerId });
    } catch (error) {
      console.error('Failed to reject call:', error);
    }
    returnHome(navigation);
  };

  // Decline the call and send a preset/custom message to the caller —
  // WhatsApp-style "reply with message".
  const declineWithMessage = async (text) => {
    if (!text?.trim()) return;
    setShowMsgOptions(false);
    setIsRinging(false);
    try { loadInCallManager()?.stopRingtone(); } catch (e) {}
    try { NativeModules.VymeraWake?.stopIncomingRing?.(); } catch (e) {}
    markCallEnded(callId);
    dismissIncomingCallAlert(callId);
    releaseWake();
    clearCallSession();
    leaveLockScreen();
    try { NativeModules.VymeraWake?.clearPendingCall?.(); } catch (e) {}
    try { NativeModules.VymeraWake?.clearAllCallUi?.(); } catch (e) {}
    try {
      await rejectCall(callId).catch(() => {});
      socket?.rejectCall({ callId, userId: callerId, reason: 'message' });
    } catch (e) {}
    try {
      const res = await dispatch(createChatAsync(callerId));
      const chat = res?.payload;
      const cid = chat?._id || chat?.id;
      if (cid) {
        await dispatch(sendMessageAsync({ chatId: cid, content: text.trim() }));
      }
    } catch (e) {
      console.warn('decline message send failed:', e.message);
    }
    returnHome(navigation);
  };

  return (
    <LinearGradient
      colors={['#1a1a2e', '#16213e', '#0f3460']}
      style={styles.container}
    >
      <StatusBar barStyle="light-content" />
      
      {/* Animated Avatar */}
      <Animated.View style={[styles.avatarContainer, { transform: [{ scale: pulseAnim }] }]}>
        <View style={styles.avatar}>
          {callerAvatar ? (
            <Image source={{ uri: callerAvatar }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarText}>
                {callerName ? callerName.charAt(0).toUpperCase() : 'U'}
              </Text>
            </View>
          )}
        </View>
      </Animated.View>

      {/* Call Info */}
      <View style={styles.callInfo}>
        <Text style={styles.callerName}>{callerName || 'Unknown'}</Text>
        <Text style={styles.callType}>
          {callType === 'video' ? 'Video Call' : 'Voice Call'}
        </Text>
        <Text style={styles.ringingText}>
          {isRinging ? 'Incoming call...' : 'Connecting...'}
        </Text>
      </View>

      {/* Call Type Icon */}
      <View style={styles.callTypeIcon}>
        <Icon
          name={callType === 'video' ? 'videocam' : 'call'}
          size={48}
          color="#fff"
        />
      </View>

      {/* Action Buttons */}
      <View style={[styles.actions, { marginBottom: 24 + insets.bottom }]}>
        <TouchableOpacity
          style={[styles.actionButton, styles.rejectButton]}
          onPress={handleRejectCall}
        >
          <Icon name="call" size={32} color="#fff" />
          <Text style={styles.actionText}>Decline</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, styles.acceptButton]}
          onPress={handleAcceptCall}
        >
          <Icon name="call" size={32} color="#fff" />
          <Text style={styles.actionText}>Accept</Text>
        </TouchableOpacity>
      </View>

      {/* Message Option */}
      <TouchableOpacity style={styles.messageOption} onPress={() => setShowMsgOptions(true)}>
        <Icon name="chatbubble" size={24} color="#fff" />
        <Text style={styles.messageText}>Message</Text>
      </TouchableOpacity>

      {/* Decline-with-message sheet — WhatsApp-style quick replies */}
      <Modal
        visible={showMsgOptions}
        transparent
        animationType="slide"
        onRequestClose={() => setShowMsgOptions(false)}
      >
        <TouchableOpacity
          style={styles.sheetBackdrop}
          activeOpacity={1}
          onPress={() => setShowMsgOptions(false)}
        />
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Decline with message</Text>
          {QUICK_REPLIES.map((q) => (
            <TouchableOpacity
              key={q}
              style={styles.sheetOption}
              onPress={() => declineWithMessage(q)}
            >
              <Icon name="chatbubble-ellipses-outline" size={20} color="#00A66B" />
              <Text style={styles.sheetOptionText}>{q}</Text>
            </TouchableOpacity>
          ))}
          <View style={styles.customRow}>
            <TextInput
              style={styles.customInput}
              placeholder="Custom message…"
              placeholderTextColor="#999"
              value={customMsg}
              onChangeText={setCustomMsg}
              onSubmitEditing={() => declineWithMessage(customMsg)}
              returnKeyType="send"
            />
            <TouchableOpacity
              style={styles.customSend}
              onPress={() => declineWithMessage(customMsg)}
            >
              <Icon name="send" size={20} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </LinearGradient>
  );
};

const QUICK_REPLIES = [
  "Can't talk right now",
  "I'll call you back later",
  "I'm in a meeting",
  "Please text me",
];

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarContainer: {
    marginBottom: 24,
  },
  avatar: {
    width: 120,
    height: 120,
    borderRadius: 60,
    overflow: 'hidden',
    borderWidth: 4,
    borderColor: '#fff',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: '#fff',
    fontSize: 48,
    fontWeight: 'bold',
  },
  callInfo: {
    alignItems: 'center',
    marginBottom: 40,
  },
  callerName: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 8,
  },
  callType: {
    fontSize: 18,
    color: '#fff',
    marginBottom: 8,
    opacity: 0.8,
  },
  ringingText: {
    fontSize: 16,
    color: '#fff',
    opacity: 0.6,
  },
  callTypeIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 60,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '80%',
    marginBottom: 40,
  },
  actionButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rejectButton: {
    backgroundColor: '#FF3B30',
  },
  acceptButton: {
    backgroundColor: '#34C759',
  },
  actionText: {
    color: '#fff',
    fontSize: 14,
    marginTop: 8,
  },
  messageOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  messageText: {
    color: '#fff',
    fontSize: 16,
    marginLeft: 8,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 34,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111',
    marginBottom: 12,
    textAlign: 'center',
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e5e5',
  },
  sheetOptionText: {
    fontSize: 15,
    color: '#222',
    marginLeft: 12,
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
  },
  customInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111',
  },
  customSend: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 10,
  },
});

export default IncomingCallScreen;
