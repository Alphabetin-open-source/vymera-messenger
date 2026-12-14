import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  Dimensions,
  StatusBar,
  Platform,
  PermissionsAndroid,
  Alert,
  Modal,
  FlatList,
  BackHandler,
  NativeModules,
  Pressable,
  Animated,
  PanResponder,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { useFocusEffect } from '@react-navigation/native';
import { endCallAsync } from '../../redux/slices/callSlice';
import { useSocket } from '../../context/SocketContext';
import webrtcService, { loadWebRTC } from '../../services/webrtcService';
import { startConference } from '../../services/callService';
import { markCallEnded, setActiveCall } from '../../utils/activeCall';
import { pushCallSignal, takeCallSignals, clearCallSignals } from '../../utils/callSignalBuffer';
import {
  getCallSession,
  setCallSession,
  updateCallSession,
  clearCallSession,
  subscribeCallSession,
} from '../../utils/callSession';
import { dismissIncomingCallAlert, leaveLockScreen } from '../../utils/wakeScreen';
import { returnHome } from '../../utils/returnHome';
import { clearAllCallNotifications } from '../../utils/backgroundService';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';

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

const CallScreen = ({ route, navigation }) => {
  const insets = useSafeAreaInsets();
  const {
    callId,
    peerId,
    peerName,
    peerAvatar,
    callType = 'audio',
    isCaller = false,
  } = route.params || {};

  const isVideo = callType === 'video';
  const w = loadWebRTC();
  const RTCView = w?.RTCView;

  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(isVideo); // video calls default to loudspeaker
  const [isOnHold, setIsOnHold] = useState(false);
  const [btOn, setBtOn] = useState(false);
  const [showAudioPicker, setShowAudioPicker] = useState(false);
  const [audioRoute, setAudioRoute] = useState(isVideo ? 'speaker' : 'earpiece');
  const routeRef = useRef(isVideo ? 'speaker' : 'earpiece');
  const [showAddCall, setShowAddCall] = useState(false);
  const { chats } = useSelector((state) => state.chat);
  const { user } = useSelector((state) => state.auth);
  const [callDuration, setCallDuration] = useState(0);
  const [timerStarted, setTimerStarted] = useState(false);
  const [status, setStatus] = useState(isCaller ? 'Calling...' : 'Connecting...');
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [addingCall, setAddingCall] = useState(false);

  const dispatch = useDispatch();
  const socket = useSocket();
  const socketInstance = socket?.socket;
  const controlsTimer = useRef(null);
  const migratingRef = useRef(false);
  const PIP_W = 110;
  const PIP_H = 160;
  const pipOrigin = useRef({
    x: Math.max(12, width - PIP_W - 16),
    y: Math.max(56, 56 + (insets?.top || 0)),
  }).current;
  const pipPos = useRef(new Animated.ValueXY(pipOrigin)).current;

  const readyRef = useRef(false); // peer connection created + local media captured
  const offerSentRef = useRef(false);
  const gotOfferRef = useRef(false);
  const answeredRef = useRef(false);
  const ringingSeenRef = useRef(false);
  const connectedRef = useRef(false);
  const endedRef = useRef(false);
  const pingInterval = useRef(null);
  const ringTimeout = useRef(null);
  const durationInterval = useRef(null);
  const reconnectTimer = useRef(null);
  const mountedRef = useRef(true);

  // The duration timer only starts once the call is actually
  // answered/connected — never while it is still ringing. It reads the
  // shared session timestamp so it stays correct after re-opening the
  // screen (e.g. the user pressed back mid-call).
  const beginDurationTimer = () => {
    if (durationInterval.current) return;
    setTimerStarted(true);
    const tick = () => {
      const at = getCallSession()?.answeredAt;
      if (at) setCallDuration(Math.floor((Date.now() - at) / 1000));
    };
    tick();
    durationInterval.current = setInterval(tick, 1000);
  };

  const socketRef = useRef(socket);
  socketRef.current = socket;
  const sendSignal = (signal) => {
    socketRef.current?.sendWebRTCSignal({ callId, userId: peerId, signal });
  };

  // The full-screen call is up. Now the notification can go.
  useEffect(() => {
    if (isCaller) return undefined;
    dismissIncomingCallAlert(callId);
    NativeModules.VymeraWake?.clearPendingCall?.();
    return undefined;
  }, [callId, isCaller]);

  // --- WebRTC setup / reattach (runs once per mount) ---
  useEffect(() => {
    let mounted = true;
    webrtcService.screenListening = true;
    webrtcService.holdSignals = false;
    // Mark this call as active so further incoming calls get a
    // "busy" auto-reject instead of ringing over this screen.
    setActiveCall(callId);
    // Do NOT start the ongoing-call shade while still ringing/connecting —
    // WhatsApp only shows that card after the call is answered.

    // If a session for this call already exists and the peer
    // connection is alive, we're returning after pressing back —
    // just reattach the streams instead of setting up again.
    const existing = getCallSession();
    const reattaching = !!(existing && existing.callId === callId && webrtcService.pc);
    if (!reattaching) {
      setCallSession({
        callId, peerId, peerName, peerAvatar, callType, isCaller,
        pickedUp: !isCaller,
        // Timer starts only when media actually connects (both sides).
        answeredAt: null,
      });
    } else if (existing?.answeredAt) {
      // Returning mid-call — restore the ongoing shade card.
      try {
        NativeModules.VymeraWake?.startCallForeground?.(peerName || 'Call', callType || 'audio');
      } catch (e) {}
    }

    const attachServiceHandlers = () => {
      const markConnected = () => {
        if (!mounted || connectedRef.current) return;
        connectedRef.current = true;
        if (reconnectTimer.current) {
          clearTimeout(reconnectTimer.current);
          reconnectTimer.current = null;
        }
        const icm = loadInCallManager();
        try { icm?.stopRingback(); } catch (e) {}
        setStatus('Connected');
        if (!getCallSession()?.answeredAt) {
          updateCallSession({ answeredAt: Date.now() });
        }
        beginDurationTimer();
        // Ongoing call notification only after pickup (WhatsApp-style).
        try {
          NativeModules.VymeraWake?.startCallForeground?.(peerName || 'Call', callType || 'audio');
        } catch (e) {}
        // Video chrome auto-hides only after pickup — never during ring.
        if (isVideo) {
          setControlsVisible(true);
          if (controlsTimer.current) clearTimeout(controlsTimer.current);
          controlsTimer.current = setTimeout(() => setControlsVisible(false), 4500);
        } else {
          setControlsVisible(true);
        }
      };

      webrtcService.on('remoteStream', (stream) => {
        if (!mounted) return;
        setRemoteStream(stream);
        // Audio/video track arrival is enough to leave Connecting even
        // before ICE reports "connected" on some Android builds.
        if (stream?.getAudioTracks?.()?.length || stream?.getVideoTracks?.()?.length) {
          markConnected();
        }
      });

      webrtcService.on('connectionState', (state) => {
        if (!mounted) return;
        if (state === 'connected') markConnected();
        else if (state === 'failed' && !connectedRef.current) {
          setStatus('Connecting...');
          webrtcService.restartIce().catch(() => {});
        }
      });

      webrtcService.on('iceState', (state) => {
        if (!mounted) return;
        if (state === 'connected' || state === 'completed') {
          markConnected();
        } else if (state === 'disconnected') {
          if (!reconnectTimer.current) {
            reconnectTimer.current = setTimeout(() => {
              reconnectTimer.current = null;
              if (mountedRef.current && !connectedRef.current) setStatus('Reconnecting...');
            }, 3000);
          }
        } else if (state === 'failed') {
          if (!connectedRef.current) {
            setStatus('Connecting...');
            webrtcService.restartIce().catch(() => {});
          }
        } else if (state === 'checking' && answeredRef.current && !connectedRef.current) {
          setStatus('Connecting...');
        }
      });

      const iceNow = webrtcService.pc?.iceConnectionState;
      const linkNow = webrtcService.pc?.connectionState;
      if (iceNow === 'connected' || iceNow === 'completed' || linkNow === 'connected') {
        markConnected();
      }
    };

    const requestPermissions = async () => {
      if (Platform.OS !== 'android') return true;
      const perms = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
      if (isVideo) perms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
      // Android 12+ needs BLUETOOTH_CONNECT granted at runtime — without it
      // the app cannot see/route audio to AirPods & BT headsets.
      if (Platform.Version >= 31) {
        perms.push('android.permission.BLUETOOTH_CONNECT');
      }
      const result = await PermissionsAndroid.requestMultiple(perms);
      return Object.values(result).every(
        (r) => r === PermissionsAndroid.RESULTS.GRANTED
      );
    };

    const init = async () => {
      if (reattaching) {
        readyRef.current = true;
        setLocalStream(webrtcService.localStream);
        setRemoteStream(webrtcService.remoteStream);
        setStatus('Connected');
        attachServiceHandlers();
        if (existing.answeredAt) beginDurationTimer();
        return;
      }

      const granted = await requestPermissions();
      if (!granted) {
        Alert.alert('Permission needed', 'Camera and microphone access is required for calls.');
        navigation.goBack();
        return;
      }

      const ok = await webrtcService
        .setup({ video: isVideo, sendSignal })
        .catch((e) => {
          console.error('WebRTC setup failed:', e);
          return false;
        });

      if (!mounted) return;
      if (!ok) {
        Alert.alert('Error', 'Calls are not supported on this device.');
        navigation.goBack();
        return;
      }

      readyRef.current = true;
      setLocalStream(webrtcService.localStream);
      webrtcService.holdSignals = false;
      attachServiceHandlers();
      takeCallSignals(callId).forEach((signal) => webrtcService.handleSignal(signal));

      // Put the speaker or earpiece on before the offer, so sound is
      // already routed when the network path comes up.
      const icm = loadInCallManager();
      // auto:false stops InCallManager's proximity-based routing —
      // that was the reason the call randomly jumped between the
      // earpiece and loudspeaker.
      icm?.start({
        media: isVideo ? 'video' : 'audio',
        auto: false,
        ringback: '',
      });
      try { icm?.setKeepScreenOn(true); } catch (e) {}
      const holdRoute = () => {
        if (!mountedRef.current) return;
        applyAudioRoute(routeRef.current);
      };
      holdRoute();
      setTimeout(holdRoute, 700);
      setTimeout(holdRoute, 1600);
      if (isCaller) {
        try { icm?.startRingback('_DTMF_'); } catch (e) {}
      }
      if (isCaller && !offerSentRef.current) {
        offerSentRef.current = true;
        updateCallSession({ offerSent: true });
        // Instant dial: offer immediately, then burst-replay while peer unlocks.
        webrtcService.makeOffer().catch((e) => console.warn('makeOffer failed:', e));
        let tries = 0;
        const boost = setInterval(() => {
          if (!mountedRef.current || connectedRef.current || endedRef.current || tries > 20) {
            clearInterval(boost);
            return;
          }
          tries += 1;
          webrtcService.replayOffer();
        }, 500);
      } else if (!isCaller) {
        // Drain anything buffered during IncomingCall hold, then ask for offer.
        takeCallSignals(callId).forEach((signal) => webrtcService.handleSignal(signal));
        socketRef.current?.socket?.emit('call-media-ready', { callId, userId: peerId });
        setStatus('Connecting...');
        // Nudge caller again shortly — first emit can race their join-call.
        setTimeout(() => {
          if (!mountedRef.current || connectedRef.current) return;
          takeCallSignals(callId).forEach((signal) => webrtcService.handleSignal(signal));
          socketRef.current?.socket?.emit('call-media-ready', { callId, userId: peerId });
          try { webrtcService.replayOffer(); } catch (e) {}
        }, 400);
      }
      applyAudioRoute(routeRef.current);
    };

    init();

    // Caller-side ring timeout: end if never answered. Kept outside the
    // cleanup below so it still fires while the user has backed out.
    if (isCaller && !reattaching) {
      ringTimeout.current = setTimeout(() => {
        if (answeredRef.current || endedRef.current) return;
        setStatus(ringingSeenRef.current ? 'No answer' : 'Unavailable');
        loadInCallManager()?.stopRingback();
        setTimeout(() => {
          socketRef.current?.endCall({ callId, userId: peerId });
          endLocally();
        }, 1200);
      }, 45000);
    }

    return () => {
      mounted = false;
      mountedRef.current = false;
      webrtcService.screenListening = false;
      if (durationInterval.current) {
        clearInterval(durationInterval.current);
        durationInterval.current = null;
      }
      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
      // Soft migrate to GroupCall (WhatsApp Add-call): keep InCallManager /
      // foreground service alive so the peer never hears a disconnect.
      const session = getCallSession();
      if (migratingRef.current || session?.migrating) {
        if (ringTimeout.current) clearTimeout(ringTimeout.current);
        if (pingInterval.current) clearInterval(pingInterval.current);
        return;
      }
      // Only tear the call down if it actually ended. If the user just
      // pressed back, the session stays alive (streams, socket events
      // and ring timers keep running) and OngoingCallBar offers a
      // way back into this screen.
      if (endedRef.current || !session) {
        setActiveCall(null);
        try { NativeModules.VymeraWake?.stopCallForeground?.(); } catch (e) {}
        if (ringTimeout.current) clearTimeout(ringTimeout.current);
        if (pingInterval.current) clearInterval(pingInterval.current);
        webrtcService.close();
        const icm = loadInCallManager();
        try { icm?.setKeepScreenOn(false); } catch (e) {}
        icm?.stop();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hardware back = minimize the call (WhatsApp-style), not end it.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (navigation.canGoBack()) {
        navigation.goBack();
        return true;
      }
      returnHome(navigation);
      return true;
    });
    return () => sub.remove();
  }, [navigation]);

  // If CallListener got call-answered first, leave "Calling..." immediately.
  useEffect(() => {
    if (!isCaller) return undefined;
    return subscribeCallSession((s) => {
      if (!s || s.callId !== callId) return;
      if (!(s.pickedUp || s.answeredAt) || answeredRef.current) return;
      answeredRef.current = true;
      if (ringTimeout.current) clearTimeout(ringTimeout.current);
      loadInCallManager()?.stopRingback();
      if (!connectedRef.current) setStatus('Connecting...');
      try { webrtcService.replayOffer(); } catch (e) {}
    });
  }, [callId, isCaller]);

  // --- Socket signalling listeners (re-attach when socket instance changes) ---
  useEffect(() => {
    if (!socketInstance) return;

    // Stay in the call room across reconnects so answer/ICE still arrive.
    try { socketInstance.emit('join-call', { callId }); } catch (e) {}

    const markPickedUp = () => {
      if (answeredRef.current) return;
      answeredRef.current = true;
      if (ringTimeout.current) clearTimeout(ringTimeout.current);
      loadInCallManager()?.stopRingback();
      if (!connectedRef.current) setStatus('Connecting...');
      updateCallSession({
        pickedUp: true,
        answeredAt: getCallSession()?.answeredAt || Date.now(),
      });
      try { webrtcService.replayOffer(); } catch (e) {}
    };

    const onSignal = (data) => {
      if (data.callId !== callId || !data.signal) return;
      const { signal } = data;
      if (signal.type === 'ready' || signal.type === 'ping') return;
      if (isCaller && signal.type === 'answer') markPickedUp();
      if (!isCaller && signal.type === 'offer') gotOfferRef.current = true;
      if (!webrtcService.pc || webrtcService.holdSignals) {
        pushCallSignal(callId, signal);
        return;
      }
      webrtcService.handleSignal(signal);
    };

    const onRinging = (data) => {
      if (data.callId !== callId || answeredRef.current) return;
      ringingSeenRef.current = true;
      setStatus('Ringing...');
    };

    const onAnswered = (data) => {
      if (data.callId !== callId) return;
      markPickedUp();
    };

    const onEnded = (data) => {
      if (data.callId !== callId) return;
      if (migratingRef.current || getCallSession()?.migrating) return;
      endLocally();
    };
    const onRejected = (data) => {
      if (data.callId !== callId) return;
      // WhatsApp-style: show WHY the call didn't connect.
      setStatus(data.reason === 'busy' ? 'User busy' : 'Call declined');
      loadInCallManager()?.stopRingback();
      setTimeout(() => endLocally(), 1500);
    };

    if (isCaller && !pingInterval.current) {
      pingInterval.current = setInterval(() => {
        if (endedRef.current || webrtcService.hasRemoteDescription) {
          clearInterval(pingInterval.current);
          pingInterval.current = null;
          return;
        }
        if (readyRef.current) webrtcService.replayOffer();
      }, 700);
    }

    const onMediaReady = (data) => {
      if (data?.callId && data.callId !== callId) return;
      if (!isCaller) return;
      markPickedUp();
      webrtcService.replayOffer();
    };

    socketInstance.on('webrtc-signal', onSignal);
    socketInstance.on('call-ringing', onRinging);
    socketInstance.on('call-answered', onAnswered);
    socketInstance.on('call-ended', onEnded);
    const onHeld = (data) => {
      if (data.callId !== callId) return;
      setStatus(data.held ? 'On hold' : 'Connected');
      webrtcService.setRemoteEnabled(!data.held);
    };
    socketInstance.on('call-rejected', onRejected);
    socketInstance.on('call-held', onHeld);
    socketInstance.on('call-media-ready', onMediaReady);

    return () => {
      socketInstance.off('webrtc-signal', onSignal);
      socketInstance.off('call-ringing', onRinging);
      socketInstance.off('call-answered', onAnswered);
      socketInstance.off('call-ended', onEnded);
      socketInstance.off('call-rejected', onRejected);
      socketInstance.off('call-held', onHeld);
      socketInstance.off('call-media-ready', onMediaReady);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socketInstance]);

  const endLocally = () => {
    if (endedRef.current || migratingRef.current) return;
    endedRef.current = true;
    markCallEnded(callId);
    clearCallSession();
    clearCallSignals(callId);
    setActiveCall(null);
    clearAllCallNotifications(callId);
    dismissIncomingCallAlert(callId);
    leaveLockScreen();
    webrtcService.close();
    const icm = loadInCallManager();
    try { icm?.setKeepScreenOn(false); } catch (e) {}
    icm?.stop();
    returnHome(navigation);
  };

  const handleEndCall = () => {
    if (endedRef.current || migratingRef.current) return;
    endedRef.current = true;
    markCallEnded(callId);
    clearCallSession();
    clearCallSignals(callId);
    setActiveCall(null);
    clearAllCallNotifications(callId);
    dismissIncomingCallAlert(callId);
    leaveLockScreen();
    socket?.endCall({ callId, userId: peerId });
    dispatch(endCallAsync(callId));
    webrtcService.close();
    const icm = loadInCallManager();
    try { icm?.setKeepScreenOn(false); } catch (e) {}
    icm?.stop();
    returnHome(navigation);
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    webrtcService.setMicEnabled(!next && !isOnHold);
    try { loadInCallManager()?.setMicrophoneMute(next || isOnHold); } catch (e) {}
  };

  const handleToggleHold = () => {
    const next = !isOnHold;
    setIsOnHold(next);
    webrtcService.setMicEnabled(!next && !isMuted);
    if (isVideo) webrtcService.setCameraEnabled(!next && !isVideoOff);
    webrtcService.setRemoteEnabled(!next);
    try { loadInCallManager()?.setMicrophoneMute(next || isMuted); } catch (e) {}
    socket?.socket?.emit('call-hold', { callId, userId: peerId, held: next });
    setStatus(next ? 'On hold' : 'Connected');
  };

  // WhatsApp-style audio output picker: earpiece / speaker / bluetooth.
  // The native layer expects SPEAKER_PHONE/EARPIECE/BLUETOOTH/WIRED_HEADSET
  // — map our ids to those names, and confirm via selectedAudioDevice.
  const ROUTE_NATIVE = {
    earpiece: 'EARPIECE',
    speaker: 'SPEAKER_PHONE',
    bluetooth: 'BLUETOOTH',
    wired: 'WIRED_HEADSET',
  };

  const applyAudioRoute = (route) => {
    const next = route || (isVideo ? 'speaker' : 'earpiece');
    routeRef.current = next;
    setAudioRoute(next);
    setBtOn(next === 'bluetooth');
    setSpeakerOn(next === 'speaker');
    try { NativeModules.VymeraWake?.setCallAudioRoute?.(next); } catch (e) {}
    const icm = loadInCallManager();
    try {
      if (next === 'speaker') icm?.setForceSpeakerphoneOn?.(true);
      else if (next === 'earpiece') icm?.setForceSpeakerphoneOn?.(false);
      icm?.setSpeakerphoneOn?.(next === 'speaker');
      icm?.chooseAudioRoute?.(ROUTE_NATIVE[next] || 'EARPIECE');
    } catch (e) {}
  };

  const pickAudioRoute = async (route) => {
    setShowAudioPicker(false);
    applyAudioRoute(route);
  };

  const handleToggleBluetooth = () => setShowAudioPicker(true);

  const handleToggleVideo = () => {
    const next = !isVideoOff;
    setIsVideoOff(next);
    webrtcService.setCameraEnabled(!next);
  };

  const handleSwitchCamera = () => {
    webrtcService.switchCamera();
  };

  const handleToggleSpeaker = () => {
    applyAudioRoute(speakerOn ? 'earpiece' : 'speaker');
  };

  // WhatsApp-style Add call: hold 1:1 → invite into conference → migrate
  // without hanging up the other person first.
  const handleAddCall = async (targetUserId, targetName) => {
    if (addingCall || migratingRef.current) return;
    if (!targetUserId || targetUserId === peerId) {
      Alert.alert('Add call', 'Choose someone who is not already on this call.');
      return;
    }
    setShowAddCall(false);
    setAddingCall(true);
    try {
      // Hold the 1:1 leg so the peer hears pause, not a drop.
      if (!isOnHold) {
        setIsOnHold(true);
        webrtcService.setMicEnabled(false);
        if (isVideo) webrtcService.setCameraEnabled(false);
        webrtcService.setRemoteEnabled(false);
        try { loadInCallManager()?.setMicrophoneMute(true); } catch (e) {}
        socket?.socket?.emit('call-hold', { callId, userId: peerId, held: true });
        setStatus('On hold');
      }

      const res = await startConference({
        callType,
        userIds: [peerId, targetUserId],
        fromCallId: callId,
      });
      const nextId = res?.call?._id || res?.call?.id;
      if (!nextId) throw new Error('no call');

      migratingRef.current = true;
      // Do NOT emit end-call / stop InCallManager — peer migrates via conference-invite.
      // Keep CallScreen under the stack so a LiveKit failure can goBack and resume 1:1.
      updateCallSession({ migrating: true, nextCallId: nextId });
      setActiveCall(nextId);

      navigation.navigate('GroupCall', {
        callId: nextId,
        callType,
        groupName: (res.names || [peerName, targetName]).filter(Boolean).join(', '),
        endsAt: res.endsAt,
        fromCallId: callId,
        resumeOnFail: true,
      });
    } catch (e) {
      migratingRef.current = false;
      updateCallSession({ migrating: false, nextCallId: null });
      setActiveCall(callId);
      Alert.alert('Add call', e?.response?.data?.message || e.message || 'Could not add this person. Try again.');
      // Resume 1:1 if merge failed.
      if (isOnHold || status === 'On hold') {
        setIsOnHold(false);
        webrtcService.setMicEnabled(!isMuted);
        if (isVideo) webrtcService.setCameraEnabled(!isVideoOff);
        webrtcService.setRemoteEnabled(true);
        try { loadInCallManager()?.setMicrophoneMute(!!isMuted); } catch (err) {}
        socket?.socket?.emit('call-hold', { callId, userId: peerId, held: false });
        setStatus('Connected');
      }
    } finally {
      setAddingCall(false);
    }
  };

  // If GroupCall fails to connect, we come back here — resume the 1:1.
  useFocusEffect(
    useCallback(() => {
      if (!migratingRef.current) return undefined;
      const session = getCallSession();
      if (!(session?.migrating && session?.callId === callId)) {
        // GroupCall joined successfully (session cleared) — don't revive 1:1.
        migratingRef.current = false;
        return undefined;
      }
      migratingRef.current = false;
      updateCallSession({ migrating: false, nextCallId: null });
      setActiveCall(callId);
      setIsOnHold(false);
      webrtcService.setMicEnabled(!isMuted);
      if (isVideo) webrtcService.setCameraEnabled(!isVideoOff);
      webrtcService.setRemoteEnabled(true);
      try { loadInCallManager()?.setMicrophoneMute(!!isMuted); } catch (e) {}
      socket?.socket?.emit('call-hold', { callId, userId: peerId, held: false });
      setStatus('Connected');
      Alert.alert('Add call', 'Could not start the group call. You are still on the original call.');
      return undefined;
    }, [callId, isMuted, isVideo, isVideoOff, peerId, socket])
  );

  const bumpControls = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimer.current) clearTimeout(controlsTimer.current);
    // WhatsApp: only video hides chrome after pickup. Audio keeps fixed controls.
    if (
      isVideo
      && (connectedRef.current || status === 'Connected' || status === 'On hold')
    ) {
      controlsTimer.current = setTimeout(() => setControlsVisible(false), 4500);
    }
  }, [status, isVideo]);

  useEffect(() => {
    // Keep audio controls always visible; video timers only after connect.
    if (!isVideo) {
      setControlsVisible(true);
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
      return undefined;
    }
    bumpControls();
    return () => {
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
    };
  }, [bumpControls, status, timerStarted, isVideo]);

  const toggleControls = () => {
    // Audio: never hide the bar (nothing else on screen).
    if (!isVideo) {
      setControlsVisible(true);
      return;
    }
    // Video: allow hide/show only after the call is picked up.
    if (!connectedRef.current && status !== 'Connected' && status !== 'On hold') {
      setControlsVisible(true);
      return;
    }
    if (controlsVisible) {
      setControlsVisible(false);
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
    } else {
      bumpControls();
    }
  };

  const pipPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2,
      onPanResponderGrant: () => {
        pipPos.extractOffset();
        bumpControls();
      },
      onPanResponderMove: Animated.event(
        [null, { dx: pipPos.x, dy: pipPos.y }],
        { useNativeDriver: false }
      ),
      onPanResponderRelease: () => {
        pipPos.flattenOffset();
        pipPos.stopAnimation(({ x, y }) => {
          const clampedX = Math.min(Math.max(8, x), width - PIP_W - 8);
          const clampedY = Math.min(
            Math.max(insets.top + 8, y),
            height - PIP_H - insets.bottom - 8
          );
          Animated.spring(pipPos, {
            toValue: { x: clampedX, y: clampedY },
            useNativeDriver: false,
            bounciness: 6,
          }).start();
        });
      },
    })
  ).current;

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Tap anywhere to show/hide chrome (WhatsApp-style) */}
      <Pressable style={StyleSheet.absoluteFill} onPress={toggleControls}>
        {/* Remote video (full screen) or audio-call avatar */}
        {isVideo && remoteStream && RTCView ? (
          <RTCView
            streamURL={remoteStream.toURL()}
            style={styles.remoteVideo}
            objectFit="cover"
            zOrder={0}
          />
        ) : (
          <View style={styles.audioBackground}>
            <View style={styles.audioGlowOuter} />
            <View style={styles.audioGlowInner} />
            <View style={styles.avatar}>
              {peerAvatar ? (
                <Image source={{ uri: peerAvatar }} style={styles.avatarImage} />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Text style={styles.avatarText}>
                    {(peerName || 'U').charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}
      </Pressable>

      {/* Call Info — hides with controls */}
      {controlsVisible && (
        <View style={[styles.callInfo, { top: 56 + insets.top }]} pointerEvents="none">
          <Text style={styles.callTypeLabel}>{isVideo ? 'Video call' : 'Voice call'}</Text>
          <Text style={styles.name}>{peerName || 'Unknown'}</Text>
          <Text style={styles.status}>{addingCall ? 'Adding…' : status}</Text>
          {!!timerStarted && (
            <Text style={styles.duration}>{formatDuration(callDuration)}</Text>
          )}
        </View>
      )}

      {/* Draggable local video PiP */}
      {isVideo && localStream && !isVideoOff && RTCView && (
        <Animated.View
          style={[styles.localVideoWrap, { transform: pipPos.getTranslateTransform() }]}
          {...pipPan.panHandlers}
        >
          <RTCView
            streamURL={localStream.toURL()}
            style={styles.localVideoFill}
            objectFit="cover"
            mirror={true}
            zOrder={2}
          />
        </Animated.View>
      )}

      {/* Peek bar when controls are hidden */}
      {!controlsVisible && (
        <Pressable
          style={[styles.controlsPeek, { bottom: 16 + insets.bottom }]}
          onPress={bumpControls}
        >
          <Icon name="chevron-up" size={22} color="#fff" />
          <Text style={styles.controlsPeekText}>Show controls</Text>
        </Pressable>
      )}

      {controlsVisible && (
      <View style={[styles.controlsPanel, { bottom: 12 + insets.bottom }]}>
        {/* Primary row — Vaarta / WhatsApp style */}
        <View style={styles.controlsRow}>
          <Pressable style={styles.controlButton} onPress={handleToggleMute}>
            <View style={[styles.controlCircle, isMuted && styles.controlCircleOn]}>
              <Icon name={isMuted ? 'mic-off' : 'mic'} size={22} color="#fff" />
            </View>
            <Text style={styles.controlLabel}>{isMuted ? 'Unmute' : 'Mute'}</Text>
          </Pressable>

          <Pressable style={styles.controlButton} onPress={handleToggleSpeaker}>
            <View style={[styles.controlCircle, speakerOn && styles.controlCircleOn]}>
              <Icon name={speakerOn ? 'volume-high' : 'volume-medium'} size={22} color="#fff" />
            </View>
            <Text style={styles.controlLabel}>Speaker</Text>
          </Pressable>

          {isVideo ? (
            <Pressable style={styles.controlButton} onPress={handleToggleVideo}>
              <View style={[styles.controlCircle, isVideoOff && styles.controlCircleDanger]}>
                <Icon name={isVideoOff ? 'videocam-off' : 'videocam'} size={22} color="#fff" />
              </View>
              <Text style={styles.controlLabel}>{isVideoOff ? 'Cam off' : 'Video'}</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.controlButton} onPress={handleToggleHold}>
              <View style={[styles.controlCircle, isOnHold && styles.controlCircleOn]}>
                <Icon name={isOnHold ? 'play' : 'pause'} size={22} color="#fff" />
              </View>
              <Text style={styles.controlLabel}>{isOnHold ? 'Resume' : 'Hold'}</Text>
            </Pressable>
          )}

          <Pressable
            style={styles.controlButton}
            onPress={() => { bumpControls(); setShowAddCall(true); }}
            disabled={addingCall}
          >
            <View style={styles.controlCircle}>
              {addingCall
                ? <Text style={{ color: '#fff', fontSize: 11 }}>…</Text>
                : <Icon name="person-add" size={22} color="#fff" />}
            </View>
            <Text style={styles.controlLabel}>Add</Text>
          </Pressable>
        </View>

        {/* Secondary tools */}
        <View style={styles.controlsRowSecondary}>
          <Pressable style={styles.controlButtonSm} onPress={handleToggleBluetooth}>
            <View style={[styles.controlCircleSm, (btOn || audioRoute !== 'earpiece') && styles.controlCircleOn]}>
              <Icon name={btOn ? 'bluetooth' : 'headset'} size={18} color="#fff" />
            </View>
            <Text style={styles.controlLabelSm}>Audio</Text>
          </Pressable>

          {isVideo ? (
            <Pressable style={styles.controlButtonSm} onPress={handleSwitchCamera}>
              <View style={styles.controlCircleSm}>
                <Icon name="camera-reverse" size={18} color="#fff" />
              </View>
              <Text style={styles.controlLabelSm}>Flip</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.controlButtonSm} onPress={() => pickAudioRoute('earpiece')}>
              <View style={[styles.controlCircleSm, audioRoute === 'earpiece' && styles.controlCircleOn]}>
                <Icon name="phone-portrait-outline" size={18} color="#fff" />
              </View>
              <Text style={styles.controlLabelSm}>Earpiece</Text>
            </Pressable>
          )}

          {isVideo && (
            <Pressable style={styles.controlButtonSm} onPress={handleToggleHold}>
              <View style={[styles.controlCircleSm, isOnHold && styles.controlCircleOn]}>
                <Icon name={isOnHold ? 'play' : 'pause'} size={18} color="#fff" />
              </View>
              <Text style={styles.controlLabelSm}>{isOnHold ? 'Resume' : 'Hold'}</Text>
            </Pressable>
          )}
        </View>

        <Pressable style={styles.endButton} onPress={handleEndCall}>
          <Icon name="call" size={28} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
        </Pressable>
        <Text style={styles.endLabel}>End</Text>
      </View>
      )}

      {/* Add-call contact picker */}
      <Modal
        visible={showAddCall}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAddCall(false)}
      >
        <Pressable
          style={styles.sheetOverlay}
          activeOpacity={1}
          onPress={() => setShowAddCall(false)}
        >
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Add to call…</Text>
            <FlatList
              data={chats}
              keyExtractor={(c) => c._id}
              style={{ maxHeight: 320 }}
              renderItem={({ item: c }) => {
                const other = c.participants?.find(
                  (p) => (p._id || p.id) !== (user?._id || user?.id)
                );
                if (!other) return null;
                const oid = other._id || other.id;
                return (
                  <Pressable
                    style={styles.sheetItem}
                    onPress={() => handleAddCall(oid, other.fullName)}
                  >
                    <View style={styles.sheetAvatar}>
                      <Text style={styles.sheetAvatarText}>
                        {(other.fullName || 'U').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <Text style={styles.sheetName}>{other.fullName}</Text>
                  </Pressable>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.sheetEmpty}>No contacts</Text>
              }
            />
          </View>
        </Pressable>
      </Modal>

      {/* Audio output picker — WhatsApp-style */}
      <Modal
        visible={showAudioPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAudioPicker(false)}
      >
        <Pressable
          style={styles.sheetOverlay}
          activeOpacity={1}
          onPress={() => setShowAudioPicker(false)}
        >
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Audio output</Text>
            {[
              { id: 'earpiece', label: 'Phone earpiece', icon: 'headset' },
              { id: 'speaker', label: 'Speaker', icon: 'volume-high' },
              { id: 'bluetooth', label: 'Bluetooth', icon: 'bluetooth' },
            ].map((r) => (
              <Pressable
                key={r.id}
                style={styles.sheetItem}
                onPress={() => pickAudioRoute(r.id)}
              >
                <Icon
                  name={r.icon}
                  size={22}
                  color={audioRoute === r.id ? '#34C759' : '#fff'}
                  style={{ width: 34 }}
                />
                <Text style={[styles.sheetName, audioRoute === r.id && { color: '#34C759' }]}>
                  {r.label}
                </Text>
                {audioRoute === r.id && (
                  <Icon name="checkmark" size={20} color="#34C759" />
                )}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  remoteVideo: {
    position: 'absolute',
    top: 0,
    left: 0,
    width,
    height,
  },
  audioBackground: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0B141A',
  },
  audioGlowOuter: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(0,166,107,0.08)',
  },
  audioGlowInner: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(0,166,107,0.12)',
  },
  avatar: {
    width: 132,
    height: 132,
    borderRadius: 66,
    marginBottom: 24,
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.18)',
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
    position: 'absolute',
    top: 100,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  callTypeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.65)',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  name: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 8,
    textAlign: 'center',
  },
  status: {
    fontSize: 16,
    color: '#fff',
    marginBottom: 8,
  },
  duration: {
    fontSize: 18,
    color: '#fff',
  },
  localVideoWrap: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 110,
    height: 160,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#333',
    zIndex: 40,
    elevation: 40,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  localVideoFill: {
    width: '100%',
    height: '100%',
  },
  controlsPeek: {
    position: 'absolute',
    alignSelf: 'center',
    left: 40,
    right: 40,
    zIndex: 25,
    elevation: 25,
    backgroundColor: 'rgba(11,20,26,0.72)',
    borderRadius: 22,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsPeekText: {
    color: '#fff',
    fontWeight: '700',
    marginLeft: 6,
    fontSize: 13,
  },
  controlsPanel: {
    position: 'absolute',
    bottom: 40,
    left: 16,
    right: 16,
    zIndex: 20,
    elevation: 24,
    backgroundColor: 'rgba(11,20,26,0.88)',
    borderRadius: 28,
    paddingTop: 18,
    paddingBottom: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'flex-start',
    alignSelf: 'stretch',
    marginBottom: 10,
  },
  controlsRowSecondary: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    alignSelf: 'stretch',
    marginBottom: 14,
  },
  controlButton: {
    width: 72,
    alignItems: 'center',
  },
  controlButtonSm: {
    width: 72,
    alignItems: 'center',
  },
  controlCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  controlCircleSm: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  controlCircleOn: {
    backgroundColor: '#00A66B',
  },
  controlCircleDanger: {
    backgroundColor: '#FF3B30',
  },
  controlLabel: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
    textAlign: 'center',
  },
  controlLabelSm: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 5,
    textAlign: 'center',
  },
  endButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#E53935',
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  endLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 12,
    paddingHorizontal: 8,
  },
  sheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  sheetAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  sheetAvatarText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  sheetName: {
    fontSize: 16,
    color: '#fff',
  },
  sheetEmpty: {
    textAlign: 'center',
    color: '#999',
    paddingVertical: 20,
  },
});

export default CallScreen;
