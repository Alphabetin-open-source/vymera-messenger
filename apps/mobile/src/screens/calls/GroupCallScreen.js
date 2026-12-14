import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Share,
  FlatList,
  Alert,
  NativeModules,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import livekitService from '../../services/livekitService';
import webrtcService from '../../services/webrtcService';
import { joinGroupCall, leaveGroupCall, startConference } from '../../services/callService';
import { useSocket } from '../../context/SocketContext';
import { leaveLockScreen } from '../../utils/wakeScreen';
import { returnHome } from '../../utils/returnHome';
import { clearCallSession, updateCallSession } from '../../utils/callSession';
import { setActiveCall } from '../../utils/activeCall';

// Register WebRTC globals so livekit-client can create peer connections
// on React Native (audio works without extra native modules).
try {
  const { registerGlobals } = require('react-native-webrtc');
  registerGlobals?.();
} catch (e) {}

let RTCView = null;
try { RTCView = require('react-native-webrtc').RTCView; } catch (e) {}

const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Group call screen (LiveKit-backed). Free tier: auto-disconnects at
// 30 minutes — the banner counts down and everyone gets dropped.
const GroupCallScreen = ({ route, navigation }) => {
  const insets = useSafeAreaInsets();
  const {
    callId,
    groupId,
    groupName,
    callType = 'audio',
    endsAt,
    joinLink,
    fromCallId,
    resumeOnFail,
  } = route.params || {};
  const { user } = useSelector((state) => state.auth);
  const socket = useSocket();

  const [participants, setParticipants] = useState([]);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [connected, setConnected] = useState(false);
  const [remaining, setRemaining] = useState(endsAt ? endsAt - Date.now() : null);
  const [held, setHeld] = useState(false);
  const [videos, setVideos] = useState({});
  const [showAdd, setShowAdd] = useState(false);
  const { chats } = useSelector((state) => state.chat);
  const endedRef = useRef(false);
  const joinedOkRef = useRef(false);

  const failBackToOneToOne = (message) => {
    if (resumeOnFail && fromCallId) {
      // Leave migrating flag so CallScreen focus can resume audio.
      updateCallSession({ callId: fromCallId, migrating: true, nextCallId: null });
      setActiveCall(fromCallId);
      Alert.alert('Add call', message || 'Could not join the group call.');
      navigation.goBack();
      return;
    }
    Alert.alert('Call ended', message || 'Could not join the group call.');
    navigation.goBack();
  };

  useEffect(() => {
    let mounted = true;

    const connect = async () => {
      try {
        const res = await joinGroupCall(callId);
        const lk = res?.livekit;
        if (!lk?.url || !lk?.token) {
          if (mounted) failBackToOneToOne('Could not join the group call.');
          return;
        }
        const result = await livekitService.connect(lk.url, lk.token, {
          adaptiveStream: true,
        });
        if (!mounted) return;
        if (!result?.success) {
          failBackToOneToOne(result?.error || 'Could not connect to the room.');
          return;
        }
        joinedOkRef.current = true;
        // 1:1 WebRTC can go away only after LiveKit is actually up.
        try { webrtcService.close(); } catch (e) {}
        clearCallSession();
        setActiveCall(callId);
        setConnected(true);
        await livekitService.setMicrophoneEnabled(true);
        if (callType === 'video') {
          await livekitService.setCameraEnabled(true).catch(() => {});
        }
        const refresh = () => {
          if (!mounted) return;
          setParticipants([
            { id: 'me', name: `${user?.fullName || 'You'} (You)`, me: true },
            ...livekitService.getRemoteParticipants().map((p) => ({
              id: p.identity,
              name: p.name || p.identity,
            })),
          ]);
        };
        livekitService.on('participantConnected', refresh);
        livekitService.on('participantDisconnected', refresh);
        livekitService.on('trackSubscribed', ({ track, participant }) => {
          if (track?.kind !== 'video' || !track.mediaStreamTrack) return;
          try {
            const { MediaStream } = require('react-native-webrtc');
            const stream = new MediaStream([track.mediaStreamTrack]);
            setVideos((prev) => ({ ...prev, [participant.identity]: stream.toURL() }));
          } catch (e) {}
        });
        livekitService.on('disconnected', () => { if (mounted) setConnected(false); });
        refresh();
      } catch (e) {
        if (mounted) {
          failBackToOneToOne(e?.response?.data?.message || 'Could not join the group call.');
        }
      }
    };
    connect();

    // 30-minute countdown (free tier limit).
    const tick = setInterval(() => {
      if (endsAt) setRemaining(endsAt - Date.now());
    }, 1000);

    const onEnded = (data) => {
      if (data?.callId !== callId || endedRef.current) return;
      endedRef.current = true;
      cleanup();
      try { clearCallSession(); } catch (e) {}
      leaveLockScreen();
      Alert.alert(
        'Call ended',
        data.reason === 'time-limit'
          ? 'The 30-minute limit was reached. Start a new call to continue.'
          : 'The group call has ended.'
      );
      returnHome(navigation);
    };
    socket?.socket?.on('group-call-ended', onEnded);

    return () => {
      mounted = false;
      clearInterval(tick);
      socket?.socket?.off('group-call-ended', onEnded);
      cleanup();
    };
  }, [callId]);

  const cleanup = () => {
    try { livekitService.disconnect(); } catch (e) {}
    try {
      const { clearAllCallNotifications } = require('../../utils/backgroundService');
      clearAllCallNotifications(callId);
    } catch (e) {}
  };

  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    try { await livekitService.setMicrophoneEnabled(!next); } catch (e) {}
  };

  const toggleSpeaker = async () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    const route = next ? 'speaker' : 'earpiece';
    try { NativeModules.VymeraWake?.setCallAudioRoute?.(route); } catch (e) {}
    try {
      const icm = require('react-native-incall-manager').default;
      icm.setForceSpeakerphoneOn?.(next);
      icm.chooseAudioRoute?.(next ? 'SPEAKER_PHONE' : 'EARPIECE');
    } catch (e) {}
    try { await livekitService.setSpeakerEnabled(next); } catch (e) {}
    setTimeout(() => {
      try { NativeModules.VymeraWake?.setCallAudioRoute?.(route); } catch (e) {}
    }, 700);
  };

  const shareLink = () => {
    const link = joinLink || `vymera://groupcall/${callId}`;
    Share.share({
      message: `Join our Vymera group call in "${groupName || 'the group'}": ${link}\n(Free calls last up to 30 minutes)`,
    }).catch(() => {});
  };

  const toggleHold = async () => {
    const next = !held;
    setHeld(next);
    try { await livekitService.setMicrophoneEnabled(!next && !muted); } catch (e) {}
  };

  const addPerson = async (userId, name) => {
    setShowAdd(false);
    try {
      const res = await startConference({ callId, userIds: [userId] });
      Alert.alert('Adding', `${res?.name || name} is being called into this call.`);
    } catch (e) {
      Alert.alert('Add call', 'Could not add this person.');
    }
  };

  const hangUp = async () => {
    if (endedRef.current) return;
    endedRef.current = true;
    cleanup();
    try { clearCallSession(); } catch (e) {}
    leaveLockScreen();
    try {
      const { clearAllCallNotifications } = require('../../utils/backgroundService');
      clearAllCallNotifications(callId);
    } catch (e) {}
    try { await leaveGroupCall(callId); } catch (e) {}
    returnHome(navigation);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.groupName}>{groupName || 'Group call'}</Text>
        <Text style={styles.status}>
          {held ? 'On hold' : connected ? 'Connected' : 'Connecting…'}
          {remaining != null && ` · ends in ${mmss(remaining)}`}
        </Text>
      </View>

      <FlatList
        data={participants.length ? participants : [{ id: 'me', name: `${user?.fullName || 'You'} (You)`, me: true }]}
        keyExtractor={(p) => String(p.id)}
        numColumns={2}
        contentContainerStyle={styles.grid}
        renderItem={({ item }) => (
          <View style={styles.participant}>
            {videos[item.id] ? (
              <RTCView streamURL={videos[item.id]} style={styles.videoTile} objectFit="cover" zOrder={0} />
            ) : (
              <View style={styles.avatar}>
                <Icon name="person" size={34} color="#fff" />
              </View>
            )}
            <Text style={styles.pName} numberOfLines={1}>{item.name}</Text>
          </View>
        )}
      />

      <TouchableOpacity style={styles.linkBtn} onPress={shareLink}>
        <Icon name="link" size={18} color="#fff" />
        <Text style={styles.linkText}>Share call link</Text>
      </TouchableOpacity>

      <View style={[styles.controls, { paddingBottom: 24 + insets.bottom }]}>
        <TouchableOpacity style={[styles.ctrl, muted && styles.ctrlActive]} onPress={toggleMute}>
          <Icon name={muted ? 'mic-off' : 'mic'} size={26} color={muted ? '#000' : '#fff'} />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.ctrl, speakerOn && styles.ctrlActive]} onPress={toggleSpeaker}>
          <Icon name={speakerOn ? 'volume-high' : 'volume-mute'} size={26} color={speakerOn ? '#000' : '#fff'} />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.ctrl, held && styles.ctrlActive]} onPress={toggleHold}>
          <Icon name={held ? 'play' : 'pause'} size={26} color={held ? '#000' : '#fff'} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.ctrl} onPress={() => setShowAdd(true)}>
          <Icon name="person-add" size={26} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.ctrl, styles.endBtn]} onPress={hangUp}>
          <Icon name="call" size={26} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
        </TouchableOpacity>
      </View>
      {showAdd && (
        <View style={styles.addSheet}>
          <Text style={styles.groupName}>Add to call</Text>
          <FlatList
            data={chats || []}
            keyExtractor={(c) => c._id}
            style={{ maxHeight: 240 }}
            renderItem={({ item }) => {
              const other = item.participants?.find((p) => (p._id || p.id) !== (user?._id || user?.id));
              if (!other) return null;
              return (
                <TouchableOpacity style={styles.addRow} onPress={() => addPerson(other._id || other.id, other.fullName)}>
                  <Text style={styles.pName}>{other.fullName}</Text>
                </TouchableOpacity>
              );
            }}
          />
          <TouchableOpacity onPress={() => setShowAdd(false)}><Text style={styles.linkText}>Close</Text></TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b141a' },
  header: { alignItems: 'center', paddingTop: 60, paddingBottom: 20 },
  groupName: { color: '#fff', fontSize: 22, fontWeight: '700' },
  status: { color: '#8696a0', fontSize: 14, marginTop: 6 },
  grid: { padding: 16 },
  participant: { width: '50%', alignItems: 'center', padding: 14 },
  videoTile: { width: 140, height: 180, borderRadius: 12, backgroundColor: '#000' },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#2a3942',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pName: { color: '#e9edef', marginTop: 8, fontSize: 14 },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: '#2a3942',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 22,
    marginBottom: 12,
  },
  linkText: { color: '#fff', marginLeft: 8, fontWeight: '600' },
  addSheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#111B21',
    padding: 16, borderTopLeftRadius: 16, borderTopRightRadius: 16,
  },
  addRow: { paddingVertical: 12 },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'center',
    paddingBottom: 44,
  },
  ctrl: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#2a3942',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlActive: { backgroundColor: '#fff' },
  endBtn: { backgroundColor: '#ea0038' },
});

export default GroupCallScreen;
