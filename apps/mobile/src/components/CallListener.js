import { useEffect, useRef } from 'react';
import { AppState, NativeModules } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { useSocket } from '../context/SocketContext';
import {
  getActiveCall,
  markCallEnded,
  runIncomingAnswer,
  setActiveCall,
  wasCallEnded,
  isStaleCallInvite,
} from '../utils/activeCall';
import { getCall } from '../services/callService';
import {
  getCallSession,
  updateCallSession,
  clearCallSession,
} from '../utils/callSession';
import webrtcService from '../services/webrtcService';
import { pushCallSignal } from '../utils/callSignalBuffer';
import {
  wakeScreen,
  openIncomingScreen,
  dismissIncomingCallAlert,
  leaveLockScreen,
  releaseWake,
  isDeviceLocked,
} from '../utils/wakeScreen';

const loadInCallManager = () => {
  try {
    return require('react-native-incall-manager').default;
  } catch (e) {
    return null;
  }
};

// Listens for socket call events globally and navigates to the
// IncomingCall screen. If the user is already in a call, the new call
// is auto-rejected with a "busy" reason (WhatsApp-style) and a missed
// call notification is posted.
//
// It also keeps an ACTIVE call alive after the user backs out of the
// call screen: signalling, answer, end and reject events are handled
// here so the conversation continues until someone actually hangs up.
const CallListener = () => {
  const navigation = useNavigation();
  const socket = useSocket();
  const socketInstance = socket?.socket;
  const ringingCalls = useRef({});
  const shownCall = useRef('');

  useEffect(() => {
    let stop = false;
    const openPendingCall = async () => {
      try {
        const pending = await NativeModules.VymeraWake?.getPendingCall?.();
        if (stop || !pending?.callId || getCallSession()) return;
        if (wasCallEnded(pending.callId)) {
          NativeModules.VymeraWake?.clearPendingCall?.();
          return;
        }
        const answering = pending.action === 'answer';
        if (!answering && !pending.fromIntent) return;
        if (!answering && shownCall.current === pending.callId) return;
        if (!answering && getActiveCall() && String(getActiveCall()).indexOf(pending.callId) !== -1) {
          NativeModules.VymeraWake?.clearPendingCall?.();
          return;
        }
        shownCall.current = '';
        navigation.navigate('Main', {
          screen: 'IncomingCall',
          params: {
            callId: pending.callId,
            callerId: pending.callerId,
            callerName: pending.callerName,
            callType: pending.callType || 'audio',
            autoAnswer: answering,
            answerNonce: answering ? Date.now() : 0,
          },
        });
      } catch (e) {}
    };
    openPendingCall();
    const pendingTimer = setInterval(openPendingCall, 400);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') openPendingCall();
    });
    return () => {
      stop = true;
      clearInterval(pendingTimer);
      appStateSub.remove();
    };
  }, [navigation]);

  useEffect(() => {
    if (!socketInstance) return;

    const onIncomingCall = async (data) => {
      if (!data?.callId) return;
      // Stale push / late socket replay — never ring a dead invite.
      if (wasCallEnded(data.callId) || isStaleCallInvite(data.createdAt)) {
        markCallEnded(data.callId);
        NativeModules.VymeraWake?.clearPendingCall?.();
        return;
      }
      // Same invite already ringing — ignore duplicates (do not busy-reject).
      if (ringingCalls.current[data.callId] || shownCall.current === data.callId) {
        return;
      }
      // Always confirm status for non-fresh invites; also verify when age is unknown.
      const freshInvite = data.createdAt && !isStaleCallInvite(data.createdAt);
      if (!freshInvite) {
        try {
          const res = await Promise.race([
            getCall(data.callId),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1200)),
          ]);
          const status = res?.call?.status;
          if (status && !['initiated', 'ringing'].includes(status)) {
            markCallEnded(data.callId);
            NativeModules.VymeraWake?.clearPendingCall?.();
            return;
          }
        } catch (e) {
          if (isStaleCallInvite(data.createdAt)) return;
        }
      }
      // Caller re-dialled while we were still ringing the previous invite:
      // supersede the stale ring instead of treating the new call as "busy".
      // This is what made repeated unanswered calls tangle into each other.
      const ringingIds = Object.keys(ringingCalls.current);
      for (const rid of ringingIds) {
        const prev = ringingCalls.current[rid];
        if (prev && prev.callerId && String(prev.callerId) === String(data.callerId)) {
          delete ringingCalls.current[rid];
          markCallEnded(rid);
          dismissIncomingCallAlert(rid);
          try { loadInCallManager()?.stopRingtone(); } catch (e) {}
          if (getActiveCall() === `ringing:${rid}`) setActiveCall(null);
          if (shownCall.current === rid) shownCall.current = '';
        }
      }
      // Clear orphan ringing: markers left after hang-up caused false "User busy".
      let active = getActiveCall();
      if (active && String(active).startsWith('ringing:')) {
        const rid = String(active).slice('ringing:'.length);
        if (!ringingCalls.current[rid]) {
          setActiveCall(null);
          active = null;
        }
      }
      let phoneBusy = false;
      try { phoneBusy = await NativeModules.VymeraWake?.isPhoneBusy?.(); } catch (e) {}
      const session = getCallSession();
      const busyForThis = phoneBusy
        || !!session
        || (!!active && active !== `ringing:${data.callId}` && active !== data.callId);
      if (busyForThis) {
        // Already on a call — tell the caller we're busy instead of
        // ringing over the active call screen.
        socket?.rejectCall({ callId: data.callId, userId: data.callerId, reason: 'busy' });
      Notifications.scheduleNotificationAsync({
        content: {
          title: data.callType === 'video' ? 'Missed video call' : 'Missed voice call',
          body: data.callerName || 'Unknown',
          sound: 'default',
          channelId: 'vymera-missed-v1',
          categoryIdentifier: 'missed',
          data: { type: 'missed-call', callerId: data.callerId, callId: data.callId },
        },
        trigger: null,
      }).catch(() => {});
        return;
      }
      ringingCalls.current[data.callId] = data;
      // Safety net: if no answer/end event ever arrives, clear the
      // ringing state after 45s so the next call can never hit a
      // phantom "busy".
      setTimeout(() => {
        if (ringingCalls.current[data.callId]) {
          notifyMissedIfRinging({ callId: data.callId });
          delete ringingCalls.current[data.callId];
          markCallEnded(data.callId);
          dismissIncomingCallAlert(data.callId);
          releaseWake();
          try { NativeModules.VymeraWake?.clearPendingCall?.(); } catch (e) {}
          try { NativeModules.VymeraWake?.clearAllCallUi?.(); } catch (e) {}
          try { loadInCallManager()?.stopRingtone(); } catch (e) {}
          if (getActiveCall() === `ringing:${data.callId}`) setActiveCall(null);
        }
      }, 45000);

      // WhatsApp parity:
      // - App open + unlocked → in-app IncomingCall only (no shade / no dual notif)
      // - Screen off / keyguard → CallStyle FSI notification (lock path)
      let locked = false;
      try { locked = await isDeviceLocked(); } catch (e) {}
      const appOpen = AppState.currentState === 'active' && !locked;

      if (!appOpen) {
        wakeScreen(30);
      }
      if (shownCall.current !== data.callId) {
        shownCall.current = data.callId;
        // Full-screen IncomingCall is the only UI. A heads-up on top of it
        // was the second small card ("dual" ring screen).
        dismissIncomingCallAlert(data.callId);
        if (!appOpen) {
          openIncomingScreen(data.callId, data.callerId, data.callerName, data.callType);
        }
        navigation.navigate('Main', {
          screen: 'IncomingCall',
          params: {
            callId: data.callId,
            callerId: data.callerId,
            callerName: data.callerName,
            callerAvatar: data.callerAvatar,
            callType: data.callType || 'audio',
          },
        });
      }
      try {
        const icm = loadInCallManager();
        if (!appOpen) icm?.turnScreenOn();
        icm?.setKeepScreenOn(true);
      } catch (e) {}
    };

    const clearRinging = (data) => {
      if (data?.callId) {
        delete ringingCalls.current[data.callId];
        dismissIncomingCallAlert(data.callId);
        releaseWake();
        try { loadInCallManager()?.stopRingtone(); } catch (e) {}
        // Clear the "ringing" busy marker too — if it stayed set, the
        // NEXT incoming call would be auto-rejected as "busy" forever.
        if (getActiveCall() === `ringing:${data.callId}`) {
          setActiveCall(null);
        }
      }
    };

    // --- Active-session handling (works even when CallScreen is not mounted) ---
    const teardownSession = (callId) => {
      markCallEnded(callId);
      try { NativeModules.VymeraWake?.clearAllCallUi?.(); } catch (e) {}
      NativeModules.VymeraWake?.clearPendingCall?.();
      try { NativeModules.VymeraWake?.stopCallForeground?.(); } catch (e) {}
      dismissIncomingCallAlert(callId);
      leaveLockScreen();
      // Always drop the green OngoingCallBar session — WhatsApp hang-up UX.
      clearCallSession();
      setActiveCall(null);
      webrtcService.close();
      const icm = loadInCallManager();
      try { icm?.setKeepScreenOn(false); } catch (e) {}
      icm?.stop();
    };

    const onSignal = (data) => {
      if (!data?.callId || !data.signal) return;
      if (data.signal.type === 'ready' || data.signal.type === 'ping') return;
      // Always buffer first — Incoming→Call handoff used to DROP offers when
      // screenListening flipped before CallScreen attached, leaving Connecting…
      pushCallSignal(data.callId, data.signal);
      if (webrtcService.screenListening && webrtcService.pc && !webrtcService.holdSignals) {
        // CallScreen socket listener owns live apply; buffer is the safety net.
        return;
      }
      if (!webrtcService.pc || webrtcService.holdSignals) return;
      const s = getCallSession();
      if (!s || data.callId !== s.callId) return;
      webrtcService.handleSignal(data.signal);
    };

    const onAnswered = (data) => {
      const s = getCallSession();
      if (!s || data.callId !== s.callId || !s.isCaller) return;
      // Bridge for CallScreen: even if its socket listener missed the
      // one-shot event, subscribeCallSession moves UI off "Calling...".
      updateCallSession({
        pickedUp: true,
        answeredAt: s.answeredAt || Date.now(),
      });
      loadInCallManager()?.stopRingback();
    };

    // Post a "Missed call" popup when an incoming call ended before we
    // could answer it (caller cancelled / timed out), like WhatsApp.
    const notifyMissedIfRinging = (data) => {
      const ringing = data?.callId && ringingCalls.current[data.callId];
      if (!ringing) return;
      Notifications.scheduleNotificationAsync({
        content: {
          title: ringing.callType === 'video' ? 'Missed video call' : 'Missed voice call',
          body: ringing.callerName || 'Unknown',
          sound: 'default',
          channelId: 'vymera-missed-v1',
          categoryIdentifier: 'missed',
          data: { type: 'missed-call', callerId: ringing.callerId, callId: data?.callId },
        },
        trigger: null,
      }).catch(() => {});
    };

    const onEnded = (data) => {
      const s = getCallSession();
      const endedId = data?.callId != null ? String(data.callId) : '';
      // Ignore hang-up for a 1:1 that is merging into a conference.
      if (s?.migrating && (endedId === String(s.callId) || endedId === String(s.nextCallId || ''))) {
        notifyMissedIfRinging(data);
        clearRinging(data);
        return;
      }
      markCallEnded(data?.callId);
      NativeModules.VymeraWake?.clearPendingCall?.();
      dismissIncomingCallAlert(data?.callId);
      // Always drop green bar / FSI / wake — never leave user stuck after hang-up.
      if (!s || !endedId || endedId === String(s.callId) || endedId === String(s.nextCallId || '')) {
        teardownSession(data?.callId || s?.callId);
      } else {
        // Stale / mismatched id: still clear UI so green bar cannot stick.
        clearCallSession();
        setActiveCall(null);
        leaveLockScreen();
        try { NativeModules.VymeraWake?.clearAllCallUi?.(); } catch (e) {}
        try { NativeModules.VymeraWake?.stopCallForeground?.(); } catch (e) {}
      }
      notifyMissedIfRinging(data);
      clearRinging(data);
    };

    const onRejected = (data) => {
      const s = getCallSession();
      const endedId = data?.callId != null ? String(data.callId) : '';
      markCallEnded(data?.callId);
      if (!s || !endedId || endedId === String(s.callId)) {
        teardownSession(data?.callId || s?.callId);
      } else {
        clearCallSession();
        setActiveCall(null);
        leaveLockScreen();
      }
      clearRinging(data);
    };

    const onConference = (data) => {
      const session = getCallSession();
      // Soft migrate from 1:1 → group (WhatsApp Add-call). Do not stop
      // InCallManager / foreground service — GroupCall needs audio.
      // Keep 1:1 WebRTC until GroupCall actually joins LiveKit.
      if (session && data.fromCallId && session.callId === data.fromCallId) {
        updateCallSession({ migrating: true, nextCallId: data.callId });
        setActiveCall(data.callId);
        navigation.navigate('Main', {
          screen: 'GroupCall',
          params: {
            callId: data.callId,
            callType: data.callType || 'audio',
            groupName: (data.names || []).join(', ') || 'Group call',
            endsAt: data.endsAt,
            fromCallId: data.fromCallId,
            resumeOnFail: true,
          },
        });
        return;
      }
      if (getActiveCall() || getCallSession()) return;
      navigation.navigate('Main', {
        screen: 'IncomingCall',
        params: {
          callId: data.callId,
          callerId: data.callerId,
          callerName: data.callerName || 'Group call',
          callType: data.callType || 'audio',
          conference: true,
          endsAt: data.endsAt,
          groupName: (data.names || []).join(', ') || 'Group call',
        },
      });
    };

    socketInstance.on('incoming-call', onIncomingCall);
    socketInstance.on('conference-invite', onConference);
    socketInstance.on('call-answered', onAnswered);
    socketInstance.on('call-ended', onEnded);
    socketInstance.on('call-rejected', onRejected);
    socketInstance.on('webrtc-signal', onSignal);
    return () => {
      socketInstance.off('incoming-call', onIncomingCall);
      socketInstance.off('conference-invite', onConference);
      socketInstance.off('call-answered', onAnswered);
      socketInstance.off('call-ended', onEnded);
      socketInstance.off('call-rejected', onRejected);
      socketInstance.off('webrtc-signal', onSignal);
    };
  }, [socketInstance, navigation]);

  return null;
};

export default CallListener;
