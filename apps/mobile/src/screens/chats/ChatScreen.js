import React, { useEffect, useState, useRef, useLayoutEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Image,
  Alert,
  ActivityIndicator,
  Modal,
  Linking,
  Keyboard,
  AppState,
  ScrollView,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDispatch, useSelector } from 'react-redux';
import { getMessagesAsync, sendMessageAsync, markAsReadAsync, hydrateMessages, editMessageAsync, deleteMessageAsync, updateMessage, removeMessage, setViewingChat, purgeExpiredMessages, clearChatMessages, starMessageAsync, flushOutbox } from '../../redux/slices/chatSlice';
import { previewTextOf } from '../../utils/messagePreview';
import { initiateCallAsync } from '../../redux/slices/callSlice';
import NetInfo from '@react-native-community/netinfo';
import { useSocket } from '../../context/SocketContext';
import InAppCamera from '../../components/InAppCamera';
import { useMatrix } from '../../context/MatrixContext';
import { uploadMedia } from '../../services/mediaService';
import { reportUser } from '../../services/userService';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Location from 'expo-location';
import { Audio, Video } from 'expo-av';
import { TouchableOpacity as Tap } from 'react-native-gesture-handler';
import { formatLastSeen, formatTimeIST } from '../../utils/format';
import { playMessagePop } from '../../utils/sound';
import { setActiveChat } from '../../utils/activeChat';
import { openMessage } from '../../utils/e2ee';
import { isDeviceLocked } from '../../utils/wakeScreen';
import { ensureContactsPermission, loadDeviceContacts, openContactsSettings } from '../../utils/deviceContacts';
import { buildContactPayload, parseContactPayload } from '../../utils/contactCard';
import { toAbsoluteUrl } from '../../utils/media';
import { dismissMessageNotification } from '../../utils/backgroundService';
import * as Notifications from 'expo-notifications';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useKeyboardOverlap } from '../../utils/keyboardInset';
import { useTheme } from '../../context/ThemeContext';
import { forwardMessage, reactToMessage } from '../../services/chatService';
import { addScheduledMessage } from '../../utils/scheduledMessages';
import { searchGifs as fetchGifs, gifCategories } from '../../utils/gifSearch';
import LinkifiedText from '../../components/LinkifiedText';
import ContactMessageCard from '../../components/ContactMessageCard';
import VideoBubble from '../../components/VideoBubble';

// --- Pure helpers (module scope → stable references for memoized rows) ---
const docNameOf = (item) => {
  try {
    const meta = typeof item.mediaMetadata === 'string'
      ? JSON.parse(item.mediaMetadata)
      : item.mediaMetadata;
    return meta?.fileName || item.mediaUrl?.split('/').pop();
  } catch (e) {
    return item.mediaUrl?.split('/').pop();
  }
};

const docSizeOf = (item) => {
  try {
    const meta = typeof item.mediaMetadata === 'string'
      ? JSON.parse(item.mediaMetadata)
      : item.mediaMetadata;
    const size = meta?.size;
    if (!size) return '';
    return size > 1048576
      ? `${(size / 1048576).toFixed(1)} MB`
      : `${Math.max(1, Math.round(size / 1024))} KB`;
  } catch (e) {
    return '';
  }
};

const locationCoordsOf = (item) => {
  try {
    const meta = typeof item.mediaMetadata === 'string'
      ? JSON.parse(item.mediaMetadata)
      : item.mediaMetadata;
    if (meta?.latitude && meta?.longitude) return { lat: meta.latitude, lng: meta.longitude };
  } catch (e) {}
  if (item.content?.includes(',')) {
    const [a, b] = item.content.split(',');
    if (a?.trim() && b?.trim()) return { lat: a.trim(), lng: b.trim() };
  }
  return null;
};

// Parse a call-log message: content is JSON
// { callType: 'audio'|'video', result: 'ended'|'missed'|'rejected', duration: secs }
const callInfoOf = (item) => {
  let info = {};
  try {
    info = typeof item.content === 'string' ? JSON.parse(item.content) : (item.content || {});
  } catch (e) {}
  const isVideo = info.callType === 'video';
  const label = isVideo ? 'Video call' : 'Voice call';
  const declined = info.result === 'rejected';
  const missed = info.result === 'missed';
  const dur = info.duration || 0;
  const durText = dur >= 60
    ? `${Math.floor(dur / 60)}m ${dur % 60}s`
    : `${dur}s`;
  return {
    callType: info.callType || 'audio',
    missed: missed || declined,
    title: declined
      ? `Declined ${isVideo ? 'video' : 'voice'} call`
      : missed
        ? `Missed ${isVideo ? 'video' : 'voice'} call`
        : label,
    sub: (missed || declined) ? '' : durText,
  };
};

const tilePoint = (lat, lng, zoom = 16) => {
  const la = Number(lat);
  const ln = Number(lng);
  const n = 2 ** zoom;
  const xFloat = ((ln + 180) / 360) * n;
  const latRad = (la * Math.PI) / 180;
  const yFloat = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n;
  return {
    x: Math.floor(xFloat),
    y: Math.floor(yFloat),
    fx: xFloat - Math.floor(xFloat),
    fy: yFloat - Math.floor(yFloat),
    zoom,
  };
};

const MapPreview = ({ lat, lng, live }) => {
  const [failed, setFailed] = useState(false);
  const pos = tilePoint(lat, lng, 16);
  if (failed || !Number.isFinite(pos.fx)) {
    return (
      <View style={[styles.locationImage, styles.mapFallback]}>
        <Icon name="location" size={28} color={live ? '#1FA855' : '#E53935'} />
        <Text style={styles.mapFallbackText}>Shared location</Text>
      </View>
    );
  }
  const tile = 256;
  const originX = pos.x - 1;
  const originY = pos.y - 1;
  const tiles = [];
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = 0; dx < 3; dx++) {
      tiles.push({
        key: `${dx}-${dy}`,
        left: dx * tile,
        top: dy * tile,
        uri: `https://tile.openstreetmap.org/${pos.zoom}/${originX + dx}/${originY + dy}.png`,
      });
    }
  }
  const pointX = (1 + pos.fx) * tile;
  const pointY = (1 + pos.fy) * tile;
  return (
    <View style={styles.mapFrame}>
      <View
        style={{
          width: tile * 3,
          height: tile * 3,
          transform: [
            { translateX: 120 - pointX },
            { translateY: 70 - pointY },
          ],
        }}
      >
        {tiles.map((t) => (
          <Image
            key={t.key}
            source={{ uri: t.uri, headers: { 'User-Agent': 'Vymera/1.2.8' } }}
            style={{ position: 'absolute', left: t.left, top: t.top, width: tile, height: tile }}
            onError={() => setFailed(true)}
          />
        ))}
      </View>
      <View style={styles.locationPin} pointerEvents="none">
        <View style={styles.locationPinGraphic}>
          <View style={[styles.locationPinHead, live && { backgroundColor: '#1FA855' }]} />
          <View style={[styles.locationPinStem, live && { backgroundColor: '#1FA855' }]} />
        </View>
      </View>
    </View>
  );
};

const openLocationMaps = (item) => {
  const c = locationCoordsOf(item);
  if (!c) return;
  Linking.openURL(`geo:${c.lat},${c.lng}?q=${c.lat},${c.lng}`)
    .catch(() =>
      Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`)
        .catch(() => Alert.alert('Error', 'Could not open Maps.'))
    );
};

const StatusIcon = ({ status, receiptsOn = true }) => {
  const shown = receiptsOn === false && status === 'read' ? 'delivered' : status;
  switch (shown) {
    case 'failed':
      return <Icon name="alert-circle" size={16} color="#FF3B30" />;
    case 'sent':
      return <Icon name="checkmark" size={16} color="#8696A0" />;
    case 'delivered':
      return <Icon name="checkmark-done" size={16} color="#8696A0" />;
    case 'read':
      return <Icon name="checkmark-done" size={16} color="#53BDEB" />;
    default:
      return <Icon name="time" size={16} color="#8696A0" />;
  }
};

// Memoized message row — rows only re-render when their own props
// change, which keeps long chats smooth while typing/scrolling.
const MessageRow = React.memo(({ item, isOwn, playingUrl, actions, styles, receiptsOn }) => (
  <View style={[styles.messageContainer, isOwn ? styles.ownMessage : styles.otherMessage]}>
    {!isOwn && (
      <TouchableOpacity
        style={styles.messageAvatar}
        onPress={() => actions.onAvatarPress(item.sender)}
      >
        {item.sender?.profilePicture ? (
          <Image source={{ uri: toAbsoluteUrl(item.sender.profilePicture) }} style={styles.avatarImage} />
        ) : (
          <View style={styles.avatarPlaceholder}>
            <Text style={styles.avatarText}>
              {item.sender?.fullName?.charAt(0) || 'U'}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    )}
    <TouchableOpacity
      style={[
        styles.messageBubble,
        isOwn ? styles.ownBubble : styles.otherBubble,
        ['image', 'video', 'location'].includes(item.messageType) && styles.mediaBubble,
        actions.highlightedId && String(actions.highlightedId) === String(item._id) && styles.highlightedBubble,
      ]}
      activeOpacity={0.8}
      onPress={() => Keyboard.dismiss()}
      onLongPress={() => actions.onLongPress(item)}
    >
      {!!item.forwardedFrom && (
        <Text style={styles.forwardedLabel}>Forwarded</Text>
      )}
      {!!(item.replyTo || item.replyToContent || item.mediaMetadata?.statusReply) && (
        <TouchableOpacity
          activeOpacity={0.7}
          style={styles.replyIndicator}
          onPress={() => actions.onReplyPress?.(item.replyTo)}
          disabled={!item.replyTo}
        >
          {!!item.mediaMetadata?.statusReply && (
            item.mediaMetadata.statusReply.mediaUrl ? (
              <Image
                source={{ uri: toAbsoluteUrl(item.mediaMetadata.statusReply.mediaUrl) }}
                style={{ width: 40, height: 40, borderRadius: 6, marginRight: 8 }}
              />
            ) : (
              <View style={{
                width: 40,
                height: 40,
                borderRadius: 6,
                marginRight: 8,
                backgroundColor: item.mediaMetadata.statusReply.background || '#075E54',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 2,
              }}
              >
                <Text style={{ color: '#fff', fontSize: 8, textAlign: 'center' }} numberOfLines={3}>
                  {item.mediaMetadata.statusReply.text || 'Status'}
                </Text>
              </View>
            )
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.replyName} numberOfLines={1}>
              {item.mediaMetadata?.statusReply
                ? (String(item.mediaMetadata.statusReply.fromId) === String(actions.myId)
                  ? 'Your status'
                  : (item.mediaMetadata.statusReply.fromName || 'Status'))
                : (item.replySenderName || 'Message')}
            </Text>
            <Text style={styles.replyText} numberOfLines={2}>
              {item.mediaMetadata?.statusReply
                ? (item.mediaMetadata.statusReply.text
                  || (item.mediaMetadata.statusReply.type === 'image' ? 'Photo'
                    : item.mediaMetadata.statusReply.type === 'video' ? 'Video' : 'Status'))
                : (item.replyToContent || 'Original message')}
            </Text>
          </View>
        </TouchableOpacity>
      )}

      {item.messageType === 'image' && item.mediaUrl ? (
        <TouchableOpacity activeOpacity={0.9} onPress={() => actions.onImagePress(item.mediaUrl)}>
          <Image source={{ uri: toAbsoluteUrl(item.mediaUrl) }} style={styles.messageImage} />
        </TouchableOpacity>
      ) : item.messageType === 'video' && item.mediaUrl ? (
        <VideoBubble
          uri={item.mediaUrl}
          onPress={() => actions.onVideoPress?.(item.mediaUrl)}
          style={styles.messageVideo}
        />
      ) : item.messageType === 'audio' && item.mediaUrl ? (
        <View style={styles.audioMessage}>
          <TouchableOpacity onPress={() => actions.onAudioPress(toAbsoluteUrl(item.mediaUrl))}>
            <Icon name={playingUrl === toAbsoluteUrl(item.mediaUrl) ? 'stop-circle' : 'play-circle'} size={28} color="#00A66B" />
          </TouchableOpacity>
          <Text style={[styles.audioDuration, isOwn ? styles.ownText : styles.otherText]}>
            {item.duration || 0}s
          </Text>
          <TouchableOpacity
            style={styles.audioRate}
            onPress={() => actions.onAudioRate?.(toAbsoluteUrl(item.mediaUrl))}
          >
            <Text style={styles.audioRateText}>
              {playingUrl === toAbsoluteUrl(item.mediaUrl) ? `${actions.audioRate || 1}x` : '1x'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : item.messageType === 'document' ? (
        <TouchableOpacity style={styles.docMessage} onPress={() => actions.onDocPress(item.mediaUrl)}>
          <View style={styles.docIconWrap}>
            <Icon name="document-text" size={26} color="#fff" />
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[styles.docName, isOwn ? styles.ownText : styles.otherText]} numberOfLines={2}>
              {docNameOf(item) || 'Document'}
            </Text>
            <Text style={styles.docHint}>
              {docSizeOf(item)}{docSizeOf(item) ? ' • ' : ''}Tap to open
            </Text>
          </View>
        </TouchableOpacity>
      ) : item.messageType === 'view_once' ? (
        <TouchableOpacity style={styles.docMessage} onPress={() => actions.onViewOnce?.(item)}>
          <View style={[styles.docIconWrap, { backgroundColor: '#AD1457' }]}>
            <Icon name="eye" size={26} color="#fff" />
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[styles.docName, isOwn ? styles.ownText : styles.otherText]}>
              {item.viewedOnce ? 'Photo opened' : 'Photo · View once'}
            </Text>
            <Text style={styles.docHint}>{item.viewedOnce ? 'Already opened' : 'Tap to open — then it disappears'}</Text>
          </View>
        </TouchableOpacity>
      ) : item.messageType === 'poll' ? (
        (() => {
          let poll = {};
          try { poll = typeof item.content === 'string' ? JSON.parse(item.content) : (item.content || {}); } catch (e) {}
          const options = Array.isArray(poll.options) ? poll.options : [];
          const votes = poll.votes || {};
          return (
            <View style={{ minWidth: 200 }}>
              <Text style={[styles.docName, isOwn ? styles.ownText : styles.otherText, { marginBottom: 8 }]}>
                {poll.question || 'Poll'}
              </Text>
              {options.map((opt, idx) => {
                const count = Object.values(votes).filter((v) => v === idx).length;
                const mine = votes[actions.myId] === idx;
                return (
                  <TouchableOpacity
                    key={`${opt}-${idx}`}
                    style={[styles.pollOption, mine && styles.pollOptionOn]}
                    onPress={() => actions.onPollVote?.(item, idx)}
                  >
                    <Text style={[styles.pollOptionText, isOwn ? styles.ownText : styles.otherText]}>{opt}</Text>
                    <Text style={styles.docHint}>{count}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          );
        })()
      ) : item.messageType === 'call' ? (
        (() => {
          const c = callInfoOf(item);
          return (
            <View style={styles.callLogRow}>
              <Icon
                name={c.callType === 'video' ? 'videocam' : 'call'}
                size={22}
                color={c.missed ? '#FF3B30' : isOwn ? '#00A66B' : '#34C759'}
              />
              <View style={{ marginLeft: 8 }}>
                <Text style={[styles.callLogTitle, isOwn ? styles.ownText : styles.otherText, c.missed && { color: '#FF3B30' }]}>
                  {c.title}
                </Text>
                {!!c.sub && <Text style={styles.docHint}>{c.sub}</Text>}
              </View>
            </View>
          );
        })()
      ) : item.messageType === 'location' ? (
        (() => {
          const c = locationCoordsOf(item);
          let meta = {};
          try {
            meta = typeof item.mediaMetadata === 'string'
              ? JSON.parse(item.mediaMetadata)
              : (item.mediaMetadata || {});
          } catch (e) {}
          const live = meta.live && meta.liveUntil && new Date(meta.liveUntil) > new Date();
          const liveEnded = meta.live && !live;
          return (
            <TouchableOpacity activeOpacity={0.85} onPress={() => actions.onLocationPress(item)}>
              <View>
                {c ? <MapPreview lat={c.lat} lng={c.lng} live={live} /> : <View style={styles.locationImage} />}
              </View>
              <View style={styles.locationRow}>
                <Icon
                  name={live ? 'radio' : 'location'}
                  size={16}
                  color={live ? '#34C759' : isOwn ? '#00A66B' : '#00A66B'}
                />
                <Text style={[styles.locationLabel, live && { color: '#1FA855' }]}>
                  {live
                    ? `Live location · until ${formatTimeIST(meta.liveUntil)}`
                    : liveEnded
                      ? 'Live location ended'
                      : 'Tap to open in Maps'}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })()
      ) : item.messageType === 'contact' ? (
        <ContactMessageCard content={item.content} textColor={isOwn ? '#111' : '#111'} />
      ) : (
        <LinkifiedText
          text={item.content}
          style={[styles.messageText, isOwn ? styles.ownText : styles.otherText]}
        />
      )}
      {(() => {
        const raw = item.reactions;
        const list = Array.isArray(raw)
          ? raw
          : (raw && typeof raw === 'object' ? Object.values(raw) : []);
        if (!list.length) return null;
        const counts = list.reduce((acc, r) => {
          const key = String((r && r.emoji) || r || '');
          if (!key) return acc;
          acc[key] = (acc[key] || 0) + 1;
          return acc;
        }, {});
        return (
          <View style={styles.reactionsContainer}>
            {Object.entries(counts).map(([emoji, count]) => (
              <View key={emoji} style={styles.reactionBadge}>
                <Text style={styles.reactionEmoji}>{emoji}</Text>
                {count > 1 ? <Text style={styles.reactionCount}>{count}</Text> : null}
              </View>
            ))}
          </View>
        );
      })()}
      <View style={styles.messageFooter}>
        {!!item.isStarred && (
          <Icon name="star" size={11} color="#F5A623" style={{ marginRight: 4 }} />
        )}
        <Text style={styles.messageTime}>
          {formatTimeIST(item.createdAt)}
        </Text>
        {!!item.encrypted && (
          <View style={styles.encryptedBadge}>
            <Icon name="lock-closed" size={10} color="#34C759" />
            <Text style={styles.encryptedText}>E2EE</Text>
          </View>
        )}
        {isOwn && <StatusIcon status={item.status} receiptsOn={receiptsOn} />}
      </View>
    </TouchableOpacity>
  </View>
));

const ChatScreen = ({ route, navigation }) => {
  const { chatId } = route.params;
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState('');
  const [chatSearch, setChatSearch] = useState('');
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [replyingTo, setReplyingTo] = useState(null);
  const [statusReply, setStatusReply] = useState(route.params?.statusReply || null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const [selectedMessage, setSelectedMessage] = useState(null);
  const [showMessageOptions, setShowMessageOptions] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const [showForward, setShowForward] = useState(false);
  const [showDisappearing, setShowDisappearing] = useState(false);
  const [disappearAfter, setDisappearAfter] = useState(null);
  const [playingUrl, setPlayingUrl] = useState(null);
  const [showAttach, setShowAttach] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [showInAppCamera, setShowInAppCamera] = useState(false);
  const [gifQuery, setGifQuery] = useState('');
  const [gifResults, setGifResults] = useState([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [showLocOptions, setShowLocOptions] = useState(false);
  const [locBusy, setLocBusy] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleText, setScheduleText] = useState('');
  const [showContactPick, setShowContactPick] = useState(false);
  const [phoneContacts, setPhoneContacts] = useState([]);
  const liveLocSub = useRef(null);
  const [pendingMedia, setPendingMedia] = useState(null);
  const [mediaCaption, setMediaCaption] = useState('');
  const flatListRef = useRef(null);
  const voiceRecording = useRef(null);
  const recordingInterval = useRef(null);
  
  const { inset: keyboardOverlap, visible: keyboardOpen, onLayout: onKeyboardLayout } = useKeyboardOverlap();
  const dispatch = useDispatch();
  const { messages, chats, presence: presenceMap } = useSelector((state) => state.chat);
  const { user } = useSelector((state) => state.auth);
  const socket = useSocket();
  const matrix = useMatrix();

  const myId = user?._id || user?.id;

  // WhatsApp-style: opened from Status → Reply with preview quote + draft.
  useEffect(() => {
    const sr = route.params?.statusReply;
    if (!sr) return;
    setStatusReply(sr);
    const label = sr.type === 'image'
      ? '📷 Status'
      : sr.type === 'video'
        ? '🎬 Status'
        : (sr.text || 'Status');
    setReplyingTo({
      _id: `status:${sr.statusId}`,
      content: label,
      messageType: 'status',
      sender: { fullName: sr.fromName || 'Status' },
      statusPreview: sr,
    });
    if (route.params?.draftMessage) {
      setMessage(String(route.params.draftMessage));
    }
  }, [route.params?.statusReply?.statusId, route.params?.draftMessage]);
  // Screen can stay mounted while another screen (profile, media
  // viewer) sits on top — only mark-read while WE are visible,
  // otherwise unseen messages would flip to blue.
  const isFocused = useIsFocused();
  const isFocusedRef = useRef(isFocused);
  isFocusedRef.current = isFocused;

  // Blue ticks only after the phone is unlocked AND this chat is on screen.
  // A locked screen, even with the chat still mounted, must stay at delivered.
  const markSeenIfVisible = async () => {
    if (!isFocusedRef.current) return;
    if (AppState.currentState !== 'active') return;
    if (await isDeviceLocked()) return;
    const receipts = await AsyncStorage.getItem('@read_receipts');
    if (receipts === 'false') return;
    socket?.markRead(chatId);
    dispatch(markAsReadAsync(chatId));
    dispatch(setViewingChat({ chatId, userId: myId }));
    dismissMessageNotification(chatId);
    Notifications.dismissAllNotificationsAsync().catch(() => {});
    Notifications.setBadgeCountAsync(0).catch(() => {});
  };

  useEffect(() => {
    if (!isFocused) return undefined;
    markSeenIfVisible();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') markSeenIfVisible();
    });
    const poll = setInterval(markSeenIfVisible, 2000);
    return () => {
      sub.remove();
      clearInterval(poll);
    };
  }, [isFocused, chatId]);

  const listedUser = chats
    .find((c) => (c._id || c.id) === chatId)
    ?.participants?.find((p) => (p._id || p.id) !== myId);
  const otherUser = listedUser
    ? { ...(route.params?.otherUser || {}), ...listedUser }
    : route.params?.otherUser;

  const startCall = async (callType) => {
    const peerId = otherUser?._id || otherUser?.id;
    if (!peerId) {
      Alert.alert('Error', 'Could not find the other user for this chat');
      return;
    }
    let result = await dispatch(initiateCallAsync({ userId: peerId, callType }));
    // One silent retry — flaky networks shouldn't dead-end the call button.
    if (!initiateCallAsync.fulfilled.match(result)) {
      result = await dispatch(initiateCallAsync({ userId: peerId, callType }));
    }
    if (initiateCallAsync.fulfilled.match(result)) {
      const call = result.payload;
      socket?.initiateCall({ userId: peerId, callType, callId: call._id });
      navigation.navigate('Call', {
        callId: call._id,
        peerId,
        peerName: otherUser.fullName,
        peerAvatar: otherUser.profilePicture,
        callType,
        isCaller: true,
      });
    } else {
      // REST failed (offline/timeout) — still ring over the socket so the
      // call isn't dead. A local id keeps signalling working; the call log
      // just won't have a server row.
      const fallbackId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        socket?.initiateCall({ userId: peerId, callType, callId: fallbackId });
        navigation.navigate('Call', {
          callId: fallbackId,
          peerId,
          peerName: otherUser.fullName,
          peerAvatar: otherUser.profilePicture,
          callType,
          isCaller: true,
        });
      } catch (e) {
        Alert.alert('Error', result.payload || 'Could not start the call');
      }
    }
  };

  const openContactProfile = (person) => {
    const p = person || otherUser;
    if (!p) return;
    navigation.navigate('ContactProfile', {
      peerId: p._id || p.id,
      peerName: p.fullName,
      peerAvatar: p.profilePhotoPrivacy === 'nobody' ? null : p.profilePicture,
      peerUsername: p.username,
      peerPhone: p.mobileNumber,
      peerAbout: p.statusMessagePrivacy === 'nobody' ? '' : p.bio,
      chatId,
    });
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      // WhatsApp-style: tap the header to open the contact's profile.
      headerTitle: () => {
        const hidePresence = otherUser?.lastSeenPrivacy === 'nobody';
        const peerKey = otherUser?._id || otherUser?.id;
        const live = peerKey ? presenceMap?.[peerKey] : null;
        const online = !hidePresence && (live ? live.online : (otherUser?.isOnline === true || otherUser?.isOnline === 1));
        const seenValue = live?.lastSeen || otherUser?.lastSeen;
        let presence = '';
        if (online) presence = 'online';
        else if (!hidePresence && seenValue) presence = formatLastSeen(seenValue);
        return (
          <TouchableOpacity onPress={() => openContactProfile()}>
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: 'bold' }}>
              {otherUser?.fullName || 'Chat'}
            </Text>
            {!!presence && (
              <Text style={{ color: online ? '#7DFFB3' : 'rgba(255,255,255,0.75)', fontSize: 12 }}>
                {presence}
              </Text>
            )}
          </TouchableOpacity>
        );
      },
      headerRight: () => (
        <View style={{ flexDirection: 'row' }}>
          <TouchableOpacity
            onPress={() => setShowChatSearch((v) => !v)}
            style={{ marginRight: 18 }}
          >
            <Icon name="search" size={22} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => startCall('audio')} style={{ marginRight: 20 }}>
            <Icon name="call" size={24} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => startCall('video')} style={{ marginRight: 16 }}>
            <Icon name="videocam" size={26} color="#fff" />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, otherUser, presenceMap]);

  // Foreground hone pe fresh fetch — socket dead reh gaya ho to bhi
  // gap wale messages aa jaate hain (dedup merge handles safely).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') dispatch(getMessagesAsync({ chatId, page: 1 }));
    });
    return () => sub.remove();
  }, [chatId, dispatch]);

  // Persist the last chunk of this conversation so the next open shows
  // messages instantly (hydrateMessages runs before the network fetch).
  const chatMessages = messages[chatId];
  useEffect(() => {
    if (chatMessages?.length) {
      const slim = chatMessages.slice(-60).map((m) => ({
        _id: m._id,
        chatId: m.chatId,
        content: m.content,
        messageType: m.messageType,
        mediaUrl: m.mediaUrl,
        mediaMetadata: m.mediaMetadata,
        duration: m.duration,
        sender: m.sender,
        senderId: m.senderId,
        status: m.status,
        createdAt: m.createdAt,
        reactions: m.reactions,
        isStarred: !!m.isStarred,
        replyTo: m.replyTo,
        replyToContent: m.replyToContent,
        replySenderName: m.replySenderName,
        forwardedFrom: m.forwardedFrom,
        isEdited: !!m.isEdited,
      }));
      AsyncStorage.setItem(`@cache_msgs_${chatId}`, JSON.stringify(slim)).catch(() => {});
    }
  }, [chatMessages, chatId]);

  // Socket reconnect pe bhi refetch — offline window me aaye messages
  // dobara miss na hon.
  useEffect(() => {
    const socketInstance = socket?.socket;
    if (!socketInstance) return;
    const refetch = () => {
      socket?.joinChat(chatId);
      dispatch(getMessagesAsync({ chatId, page: 1 }));
    };
    socketInstance.on('connect', refetch);
    return () => socketInstance.off('connect', refetch);
  }, [socket?.socket, chatId, dispatch]);

  useEffect(() => {
    const row = chats.find((c) => (c._id || c.id) === chatId);
    const days = Number(row?.autoDeleteDays || 0);
    if (days > 0) dispatch(purgeExpiredMessages({ chatId, days }));
  }, [chatId, chats, dispatch]);

  useEffect(() => {
    // Phone copy first, then only new envelopes from the server.
    // The server does not store old messages, so it must not win the race.
    AsyncStorage.getItem(`@cache_msgs_${chatId}`)
      .then((raw) => {
        if (raw) dispatch(hydrateMessages({ chatId, messages: JSON.parse(raw) }));
      })
      .catch(() => {})
      .finally(() => dispatch(getMessagesAsync({ chatId, page: 1 })));
    socket?.joinChat(chatId);
    setActiveChat(chatId);
    dispatch(setViewingChat({ chatId, userId: myId }));

    // Listen for new messages via socket
    const onNewMessage = async (data) => {
      if (data.chatId === chatId) {
        const message = await openMessage(data.message, myId);
        dispatch({ type: 'chat/addMessage', payload: { chatId, message } });
        if (message?._id && !message.locked) socket?.socket?.emit('message-ack', { messageId: message._id });
        // Mark read instantly only while this chat is actually on
        // screen — a mounted-but-hidden screen must not send blue ticks.
        if (data.message?.sender?._id !== myId && data.message?.senderId !== myId) {
          markSeenIfVisible();
        }
      }
    };
    // Listen for message read status updates — only mark MY messages
    // (the reader's own messages shouldn't flip to blue).
    const onMessagesRead = (data) => {
      if (data.chatId === chatId) {
        dispatch({ type: 'chat/updateMessageStatus', payload: { chatId, status: 'read', userId: data.userId } });
      }
    };
    // Listen for message delivered status updates
    const onDelivered = (data) => {
      dispatch({ type: 'chat/updateSingleMessageStatus', payload: { messageId: data.messageId, status: data.status } });
    };
    // Live-location stream: move the shared map pin in real time.
    const onLocationUpdate = (data) => {
      if (data.chatId !== chatId) return;
      dispatch({
        type: 'chat/updateMessage',
        payload: {
          chatId,
          messageId: data.messageId,
          updates: {
            mediaMetadata: {
              latitude: data.latitude,
              longitude: data.longitude,
              live: true,
              liveUntil: data.liveUntil,
            },
          },
        },
      });
    };
    socket?.socket?.on('new-message', onNewMessage);
    socket?.socket?.on('messages-read', onMessagesRead);
    socket?.socket?.on('message-delivered', onDelivered);
    const onMessageUpdated = async (data) => {
      if (data.chatId !== chatId || !data.message?._id) return;
      const message = await openMessage(data.message, myId);
      dispatch(updateMessage({ chatId, messageId: message._id, updates: message }));
      if (!message.locked) socket?.socket?.emit('message-ack', { messageId: message._id });
    };
    const onMessageDeleted = (data) => {
      if (data.chatId !== chatId) return;
      dispatch(removeMessage({ chatId, messageId: data.messageId }));
    };
    const onChatCleared = (data) => {
      if (data.chatId !== chatId) return;
      dispatch(clearChatMessages({ chatId }));
    };
    socket?.socket?.on('location-update', onLocationUpdate);
    socket?.socket?.on('message-updated', onMessageUpdated);
    socket?.socket?.on('message-deleted', onMessageDeleted);
    socket?.socket?.on('chat-cleared', onChatCleared);

    return () => {
      setActiveChat(null);
      dispatch(setViewingChat({ chatId: null, userId: null }));
      socket?.leaveChat(chatId);
      // Remove ONLY this screen's handlers — off(event) without a
      // handler would also remove the global notification listeners
      // and kill message tones/popups for the rest of the session.
      socket?.socket?.off('new-message', onNewMessage);
      socket?.socket?.off('messages-read', onMessagesRead);
      socket?.socket?.off('message-delivered', onDelivered);
      socket?.socket?.off('location-update', onLocationUpdate);
      socket?.socket?.off('message-updated', onMessageUpdated);
      socket?.socket?.off('message-deleted', onMessageDeleted);
      socket?.socket?.off('chat-cleared', onChatCleared);
    };
  }, [chatId, dispatch, socket]);

  const sendingRef = useRef(0);
  const handleSendMessage = async () => {
    const now = Date.now();
    if (!message.trim() || now - sendingRef.current < 350) return;
    sendingRef.current = now;

    let messageData = {
      content: message,
      messageType: 'text',
    };

    // Android poll helper: "POLL: Question | A | B | C"
    const pollMatch = message.trim().match(/^POLL:\s*(.+)$/i);
    if (pollMatch) {
      const parts = pollMatch[1].split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 3) {
        messageData = {
          content: JSON.stringify({ question: parts[0], options: parts.slice(1), votes: {} }),
          messageType: 'poll',
        };
      }
    }

    // Handle reply (including status reply preview)
    if (replyingTo) {
      const isStatus = String(replyingTo._id || '').startsWith('status:') || replyingTo.messageType === 'status';
      const replyOwn = String(replyingTo.sender?._id || replyingTo.senderId) === String(myId);
      messageData.replyTo = isStatus ? null : replyingTo._id;
      messageData.replyToContent = isStatus
        ? (replyingTo.content || 'Status')
        : previewTextOf(replyingTo);
      messageData.replySenderName = isStatus
        ? (replyingTo.statusPreview?.fromName || statusReply?.fromName || 'Status')
        : (replyOwn ? 'You' : (replyingTo.sender?.fullName || replyingTo.replySenderName || 'Message'));
      if (isStatus && (replyingTo.statusPreview || statusReply)) {
        messageData.mediaMetadata = {
          ...(messageData.mediaMetadata || {}),
          statusReply: replyingTo.statusPreview || statusReply,
        };
      }
    }

    if (editingMessage) {
      const messageId = editingMessage._id;
      const content = message;
      setMessage('');
      setEditingMessage(null);
      try {
        const result = await dispatch(editMessageAsync({ chatId, messageId, content }));
        if (editMessageAsync.rejected.match(result)) {
          Alert.alert('Edit', result.payload || 'Could not edit this message.');
        }
      } catch (error) {
        Alert.alert('Edit', 'Could not edit this message.');
      }
      return;
    }

    const net = await NetInfo.fetch();
    const tempMessage = {
      _id: `temp-${Date.now()}`,
      ...messageData,
      sender: user,
      createdAt: new Date().toISOString(),
      status: net.isConnected === false ? 'sent' : 'sending',
      encrypted: matrix?.isCryptoReady,
    };

    // Optimistic update
    dispatch({ type: 'chat/addMessage', payload: { chatId, message: tempMessage } });
    playMessagePop();
    setMessage('');
    setReplyingTo(null);
    setStatusReply(null);
    setEditingMessage(null);
    requestAnimationFrame(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    });

    try {
      const result = await dispatch(sendMessageAsync({
        chatId,
        ...messageData,
        tempId: tempMessage._id,
        recipientId: otherUser?._id || otherUser?.id,
        recipientKey: otherUser?.e2eePublicKey,
      }));
      if (sendMessageAsync.rejected.match(result)) {
        if (result.payload === 'offline' || result.payload === 'retry') {
          setTimeout(() => dispatch(flushOutbox()), 1500);
        } else {
          Alert.alert('Message', result.payload || 'Failed to send message');
        }
      }
    } catch (error) {
      Alert.alert('Message', 'Failed to send message');
    }
  };

  const handleReply = (item) => {
    setReplyingTo(item);
    setEditingMessage(null);
    setShowMessageOptions(false);
  };

  const handleEdit = (item) => {
    if (String(item.sender?._id || item.senderId) !== String(myId)) return;
    if (item.status === 'read') {
      Alert.alert('Edit', 'This message has been seen, so it can no longer be edited.');
      return;
    }
    if (item.messageType && item.messageType !== 'text') {
      Alert.alert('Edit', 'Only text messages can be edited.');
      return;
    }
    setEditingMessage(item);
    setMessage(item.content || '');
    setReplyingTo(null);
    setShowMessageOptions(false);
  };

  const handleDelete = (item) => {
    if (item.status === 'read') {
      Alert.alert('Delete', 'This message has been seen, so it can no longer be deleted.');
      return;
    }
    Alert.alert(
      'Delete message',
      'Delete this message? This is only possible until the other person sees it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setShowMessageOptions(false);
            const result = await dispatch(deleteMessageAsync({ chatId, messageId: item._id }));
            if (deleteMessageAsync.rejected.match(result)) {
              Alert.alert('Delete', result.payload || 'Could not delete this message.');
            }
          },
        },
      ]
    );
  };

  const handleReportMessage = (message) => {
    const reportedId = message?.sender?._id || message?.senderId || otherUser?._id || otherUser?.id;
    if (!reportedId || reportedId === (user?._id || user?.id)) return;
    Alert.alert('Report message', 'This sends the message to our moderation team.', [
      { text: 'Spam', onPress: () => sendReport(reportedId, message, 'spam') },
      { text: 'Harassment', onPress: () => sendReport(reportedId, message, 'harassment') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const sendReport = async (reportedId, message, reason) => {
    try {
      await reportUser({
        reportedId,
        reason,
        reportType: 'message',
        messageId: message?._id || message?.id,
        description: String(message?.content || '').slice(0, 500),
      });
      setShowMessageOptions(false);
      Alert.alert('Report sent', 'Thanks. Our team will review this message.');
    } catch (e) {
      Alert.alert('Error', 'Could not send the report.');
    }
  };

  const handleForward = async (message) => {
    setSelectedMessage(message);
    setShowForward(true);
    setShowMessageOptions(false);
  };

  const handleReaction = async (item, emoji) => {
    try {
      setShowMessageOptions(false);
      const res = await reactToMessage(chatId, item._id, emoji);
      const reactions = res?.message?.reactions;
      if (reactions) {
        dispatch(updateMessage({ chatId, messageId: item._id, updates: { reactions } }));
      }
    } catch (error) {
      Alert.alert('React', 'Could not add that reaction.');
    }
  };

  const handleSetDisappearing = async (message, seconds) => {
    try {
      await dispatch({ type: 'chat/setDisappearing', payload: { messageId: message._id, disappearAfter: seconds } });
      setShowDisappearing(false);
      setDisappearAfter(null);
    } catch (error) {
      Alert.alert('Error', 'Failed to set disappearing messages');
    }
  };

  // Generic media send: optimistic bubble -> upload -> REST send.
  const sendMediaMessage = async ({ uri, messageType, mime, name, mediaMetadata, caption }) => {
    const tempMessage = {
      _id: `temp-${Date.now()}`,
      content: caption || '',
      messageType,
      mediaUrl: uri,
      mediaMetadata,
      sender: user,
      createdAt: new Date().toISOString(),
      status: 'sending',
    };
    dispatch({ type: 'chat/addMessage', payload: { chatId, message: tempMessage } });
    try {
      const uploaded = await uploadMedia({ uri, type: mime, name });
      const mediaUrl = uploaded.url || uploaded.mediaUrl || uri;
      await dispatch(sendMessageAsync({
        chatId,
        content: caption || '',
        messageType,
        mediaUrl,
        mediaMetadata,
        tempId: tempMessage._id,
      }));
    } catch (error) {
      console.error(`${messageType} send failed:`, error);
      dispatch(updateMessage({
        chatId,
        messageId: tempMessage._id,
        updates: { status: 'failed' },
      }));
      Alert.alert('Error', `Failed to send ${messageType}`);
    }
  };

  // WhatsApp-style compose preview: after picking, the media is shown
  // full-screen with a caption bar; Send commits the upload.
  const queueMediaPreview = (asset, fromCamera = false) => {
    const isVid = asset.type === 'video';
    setPendingMedia({
      uri: asset.uri,
      messageType: isVid ? 'video' : 'image',
      mime: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
      name:
        asset.fileName ||
        `${fromCamera ? 'camera' : 'media'}-${Date.now()}.${isVid ? 'mp4' : 'jpg'}`,
      mediaMetadata: { fileName: asset.fileName },
    });
    setMediaCaption('');
  };

  const handleSendPendingMedia = async () => {
    if (!pendingMedia) return;
    const media = pendingMedia;
    setPendingMedia(null);
    await sendMediaMessage({ ...media, caption: mediaCaption.trim() });
  };

  // Gallery picker — photos AND videos (WhatsApp-style).
  const handlePickMedia = async () => {
    setShowAttach(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Photo access is required to send images.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsEditing: false,
      quality: 0.7,
    });
    if (result.canceled) return;
    queueMediaPreview(result.assets[0]);
  };

  const handleCamera = () => {
    setShowAttach(false);
    setShowInAppCamera(true);
  };

  const handlePickAudio = async () => {
    setShowAttach(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      await sendMediaMessage({
        uri: file.uri,
        messageType: 'audio',
        mime: file.mimeType || 'audio/mpeg',
        name: file.name || `audio-${Date.now()}`,
        mediaMetadata: { fileName: file.name, size: file.size },
      });
    } catch (e) {
      Alert.alert('Error', 'Could not send that audio file.');
    }
  };

  const handleShareContact = async () => {
    setShowAttach(false);
    const ok = await ensureContactsPermission();
    if (!ok) {
      openContactsSettings();
      return;
    }
    try {
      const list = await loadDeviceContacts();
      setPhoneContacts(list);
      setShowContactPick(true);
    } catch (e) {
      Alert.alert('Contacts', 'Could not read your contacts.');
    }
  };

  const sendContactCard = (person) => {
    setShowContactPick(false);
    const payload = buildContactPayload(person);
    dispatch(sendMessageAsync({
      chatId,
      content: JSON.stringify(payload),
      messageType: 'contact',
    }));
  };

  const handleCreatePoll = () => {
    setShowAttach(false);
    setPollQuestion('');
    setPollOptions(['', '']);
    setShowPollModal(true);
  };

  const submitPoll = async () => {
    const question = pollQuestion.trim();
    const options = pollOptions.map((s) => s.trim()).filter(Boolean);
    if (!question) {
      Alert.alert('Poll', 'Add a question.');
      return;
    }
    if (options.length < 2) {
      Alert.alert('Poll', 'Add at least two options.');
      return;
    }
    setShowPollModal(false);
    await dispatch(sendMessageAsync({
      chatId,
      content: JSON.stringify({ question, options, votes: {} }),
      messageType: 'poll',
      recipientId: otherUser?._id || otherUser?.id,
      recipientKey: otherUser?.e2eePublicKey,
    }));
  };

  const handleViewOnce = async () => {
    setShowAttach(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      await sendMediaMessage({
        uri: asset.uri,
        messageType: 'view_once',
        mime: asset.mimeType || 'image/jpeg',
        name: `once-${Date.now()}.jpg`,
        mediaMetadata: { viewOnce: true, width: asset.width, height: asset.height },
      });
    } catch (e) {
      Alert.alert('View once', e.message || 'Could not send view-once photo.');
    }
  };

  const handleScheduleMessage = () => {
    setShowAttach(false);
    setScheduleText((message || '').trim());
    setShowScheduleModal(true);
  };

  const confirmSchedule = async (sendAt, label) => {
    const draft = scheduleText.trim();
    if (!draft) {
      Alert.alert('Schedule', 'Type the message to send later.');
      return;
    }
    try {
      await addScheduledMessage({
        chatId,
        content: draft,
        sendAt,
        peerName: otherUser?.fullName,
        recipientId: otherUser?._id || otherUser?.id,
        recipientKey: otherUser?.e2eePublicKey,
      });
      setShowScheduleModal(false);
      setScheduleText('');
      setMessage('');
      Alert.alert('Scheduled', `Message will send ${label} while Vymera can run in the background.`);
    } catch (e) {
      Alert.alert('Schedule', e.message || 'Could not schedule.');
    }
  };

  const handlePickDocument = async () => {
    setShowAttach(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      await sendMediaMessage({
        uri: file.uri,
        messageType: 'document',
        mime: file.mimeType || 'application/octet-stream',
        name: file.name || `document-${Date.now()}`,
        mediaMetadata: { fileName: file.name, size: file.size },
      });
    } catch (e) {
      console.error('Document pick failed:', e);
      Alert.alert('Error', 'Could not open the document picker.');
    }
  };

  const handleShareLocation = () => {
    setShowAttach(false);
    setShowLocOptions(true);
  };

  const sendLocationMessage = async (meta, label) => {
    const tempMessage = {
      _id: `temp-${Date.now()}`,
      content: `${meta.latitude},${meta.longitude}`,
      messageType: 'location',
      mediaMetadata: meta,
      sender: user,
      createdAt: new Date().toISOString(),
      status: 'sending',
    };
    dispatch({ type: 'chat/addMessage', payload: { chatId, message: tempMessage } });
    const result = await dispatch(sendMessageAsync({
      chatId,
      content: `${meta.latitude},${meta.longitude}`,
      messageType: 'location',
      mediaMetadata: meta,
      tempId: tempMessage._id,
    }));
    // Thunk resolves to { chatId, message, tempId } — return the message
    // itself so callers can use sent._id for live-location streaming.
    return sendMessageAsync.fulfilled.match(result) ? result.payload?.message : null;
  };

  // Balanced accuracy can hang/timeout on devices without Play services —
  // try last-known first, then a current fix with a hard timeout.
  const getCoords = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow location access to share where you are.');
      return null;
    }
    try {
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      const cur = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          mayShowUserSettingsDialog: true,
        }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 12000)),
      ]).catch(() => null);
      if (cur?.coords) return cur.coords;
      if (last?.coords) return last.coords;
      return null;
    } catch (e) {
      return null;
    }
  };

  const sendCurrentLocation = async () => {
    if (locBusy) return;
    setLocBusy(true);
    try {
      const coords = await getCoords();
      if (!coords) {
        Alert.alert('Location', 'Turn on GPS / location permission, then try again.');
        return;
      }
      setShowLocOptions(false);
      await sendLocationMessage({
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
    } catch (e) {
      console.error('Location share failed:', e);
      Alert.alert('Location', 'Could not send your current location.');
    } finally {
      setLocBusy(false);
    }
  };

  // WhatsApp/Vaarta-style live location: stream pin updates for `minutes`.
  const shareLiveLocation = async (minutes) => {
    if (locBusy) return;
    setLocBusy(true);
    try {
      // Background permission helps live updates when the screen sleeps.
      try {
        const bg = await Location.requestBackgroundPermissionsAsync();
        if (!bg.granted) {
          // Still allow live share with foreground-only updates.
        }
      } catch (e) {}
      const coords = await getCoords();
      if (!coords) {
        Alert.alert('Location', 'Turn on GPS / location permission, then try again.');
        return;
      }
      setShowLocOptions(false);
      const liveUntil = new Date(Date.now() + minutes * 60000).toISOString();
      const meta = {
        latitude: coords.latitude,
        longitude: coords.longitude,
        live: true,
        liveUntil,
      };
      const sent = await sendLocationMessage(meta, 'Live location');
      if (!sent?._id) {
        Alert.alert('Location', 'Could not share live location.');
        return;
      }

      if (liveLocSub.current?.remove) liveLocSub.current.remove();
      try {
        liveLocSub.current = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 8000,
            distanceInterval: 8,
          },
          (p) => {
            if (Date.now() > new Date(liveUntil).getTime()) {
              liveLocSub.current?.remove?.();
              liveLocSub.current = null;
              return;
            }
            socket?.socket?.emit('live-location-update', {
              messageId: sent._id,
              chatId,
              latitude: p.coords.latitude,
              longitude: p.coords.longitude,
              liveUntil,
            });
          }
        );
      } catch (watchErr) {
        console.warn('Live location watch failed:', watchErr);
      }
    } catch (e) {
      console.error('Live location failed:', e);
      Alert.alert('Location', 'Could not share live location.');
    } finally {
      setLocBusy(false);
    }
  };

  const searchGifs = async (q) => {
    setGifLoading(true);
    try {
      const urls = await fetchGifs(q);
      setGifResults(urls);
    } catch (e) {
      setGifResults([]);
    } finally {
      setGifLoading(false);
    }
  };

  useEffect(() => {
    if (!showGifPicker) return undefined;
    setGifQuery('');
    searchGifs('');
    return undefined;
  }, [showGifPicker]);

  const sendGif = async (url) => {
    setShowGifPicker(false);
    try {
      await dispatch(sendMessageAsync({
        chatId,
        content: 'GIF',
        messageType: 'image',
        mediaUrl: url,
        recipientId: otherUser?._id || otherUser?.id,
        recipientKey: otherUser?.e2eePublicKey,
      }));
    } catch (e) {
      Alert.alert('GIF', 'Could not send that GIF.');
    }
  };

  const openAttachment = (url, title) => {
    const abs = toAbsoluteUrl(url);
    if (abs) Linking.openURL(abs).catch(() => Alert.alert('Error', 'Could not open this file.'));
  };

  // In-app full-screen viewer (WhatsApp-style) instead of the browser.
  const viewImage = (url) => {
    const abs = toAbsoluteUrl(url);
    if (abs) navigation.navigate('MediaViewer', { uri: abs, title: 'Image' });
  };
  const viewVideo = (url) => {
    const abs = toAbsoluteUrl(url);
    if (abs) navigation.navigate('MediaViewer', { uri: abs, title: 'Video', mediaType: 'video' });
  };

  // mediaMetadata may arrive as an object or a JSON string.
  // Forward by re-sealing local plaintext into the target chat (E2EE-safe).
  const handleForwardTo = async (target) => {
    if (!selectedMessage) return;
    const targetChatId = target?._id || target?.id || target;
    if (!targetChatId) return;
    const msg = selectedMessage;
    const targetChat = (chats || []).find((c) => String(c._id || c.id) === String(targetChatId));
    const peer = (targetChat?.participants || []).find(
      (p) => String(p._id || p.id) !== String(myId)
    );
    setShowForward(false);
    setSelectedMessage(null);
    try {
      // Prefer local plaintext/media — server copy may already be an empty husk.
      const result = await dispatch(sendMessageAsync({
        chatId: targetChatId,
        content: msg.content || '',
        messageType: msg.messageType || 'text',
        mediaUrl: msg.mediaUrl || null,
        mediaMetadata: msg.mediaMetadata || null,
        duration: msg.duration || null,
        forwardedFrom: msg._id,
        recipientId: peer?._id || peer?.id,
        recipientKey: peer?.e2eePublicKey,
      }));
      if (sendMessageAsync.rejected.match(result)) {
        // Fallback: legacy server forward (works for unsealed media rows).
        await forwardMessage(chatId, msg._id, targetChatId);
      }
      Alert.alert('Forwarded', 'Message forwarded successfully.');
    } catch (e) {
      Alert.alert('Forward', e?.response?.data?.message || e.message || 'Could not forward this message.');
    }
  };

  const jumpToMessage = useCallback((messageId) => {
    if (!messageId) return;
    const list = [...(messages[chatId] || [])].reverse();
    const index = list.findIndex((m) => String(m._id) === String(messageId));
    if (index < 0) {
      Alert.alert('Reply', 'Original message is no longer in this chat.');
      return;
    }
    setHighlightedId(messageId);
    requestAnimationFrame(() => {
      flatListRef.current?.scrollToIndex({
        index,
        animated: true,
        viewPosition: 0.35,
      });
    });
    setTimeout(() => setHighlightedId(null), 1800);
  }, [messages, chatId]);

  const voiceSound = useRef(null);
  const [audioRate, setAudioRate] = useState(1);
  const handleAudioRate = async (url) => {
    const abs = toAbsoluteUrl(url);
    const next = audioRate === 1 ? 1.5 : audioRate === 1.5 ? 2 : 1;
    setAudioRate(next);
    if (playingUrl === abs && voiceSound.current) {
      try { await voiceSound.current.setRateAsync(next, true); } catch (e) {}
    }
  };
  const handlePlayAudio = async (url) => {
    const abs = toAbsoluteUrl(url);
    if (!abs) return;
    try {
      if (playingUrl === abs) {
        await voiceSound.current?.stopAsync();
        await voiceSound.current?.unloadAsync();
        voiceSound.current = null;
        setPlayingUrl(null);
        return;
      }
      if (voiceSound.current) {
        await voiceSound.current.unloadAsync().catch(() => {});
        voiceSound.current = null;
      }
      await Audio.setAudioModeAsync({
        playsInSilentModeIOS: true,
        allowsRecordingIOS: false,
        playThroughEarpieceAndroid: false,
        shouldDuckAndroid: true,
      });
      const { sound } = await Audio.Sound.createAsync(
        { uri: abs },
        { shouldPlay: true, rate: audioRate, shouldCorrectPitch: true }
      );
      voiceSound.current = sound;
      setPlayingUrl(abs);
      try { await sound.setRateAsync(audioRate, true); } catch (e) {}
      sound.setOnPlaybackStatusUpdate((st) => {
        if (st.didJustFinish) {
          setPlayingUrl(null);
          sound.unloadAsync().catch(() => {});
          voiceSound.current = null;
        }
      });
    } catch (e) {
      console.warn('Audio playback failed:', e.message);
      Alert.alert('Voice message', 'Could not play this voice message.');
    }
  };

  const handleStartRecording = async () => {
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Microphone access is required for voice messages.');
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        playThroughEarpieceAndroid: false,
        shouldDuckAndroid: true,
      });
      const recording = new Audio.Recording();
      await recording.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await recording.startAsync();
      voiceRecording.current = recording;
      setIsRecording(true);
      setRecordingDuration(0);
      recordingInterval.current = setInterval(() => {
        setRecordingDuration((prev) => prev + 1);
      }, 1000);
    } catch (error) {
      console.warn('Recording failed:', error?.message);
      Alert.alert('Error', 'Failed to start recording');
    }
  };

  const handleCancelRecording = async () => {
    clearInterval(recordingInterval.current);
    const recording = voiceRecording.current;
    voiceRecording.current = null;
    try { await recording?.stopAndUnloadAsync(); } catch (e) {}
    setIsRecording(false);
    setRecordingDuration(0);
  };

  const handleStopRecording = async () => {
    const seconds = recordingDuration;
    clearInterval(recordingInterval.current);
    setIsRecording(false);
    const recording = voiceRecording.current;
    voiceRecording.current = null;
    try {
      if (!recording) return;
      await recording.stopAndUnloadAsync();
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        playThroughEarpieceAndroid: false,
      });
      const result = recording.getURI();
      if (!result) {
        Alert.alert('Voice message', 'Nothing was recorded.');
        return;
      }
      const tempMessage = {
        _id: `temp-${Date.now()}`,
        content: 'Voice message',
        messageType: 'audio',
        mediaUrl: result,
        duration: seconds,
        sender: user,
        createdAt: new Date().toISOString(),
        status: 'sending',
      };
      dispatch({ type: 'chat/addMessage', payload: { chatId, message: tempMessage } });
      try {
        const uploaded = await uploadMedia({
          uri: result,
          type: 'audio/mp4',
          name: `voice-${Date.now()}.m4a`,
        });
        const mediaUrl = uploaded.url || uploaded.mediaUrl || result;
        await dispatch(sendMessageAsync({
          chatId,
          content: 'Voice message',
          messageType: 'audio',
          mediaUrl,
          duration: seconds,
          tempId: tempMessage._id,
        }));
      } catch (error) {
        console.error('Voice send failed:', error);
        dispatch(updateMessage({
          chatId,
          messageId: tempMessage._id,
          updates: { status: 'failed' },
        }));
        Alert.alert('Error', 'Failed to send voice message');
      }
      setRecordingDuration(0);
    } catch (error) {
      Alert.alert('Error', 'Failed to stop recording');
      setRecordingDuration(0);
    }
  };

  // Stable action bundle so memoized rows never re-render for a new
  // function identity.
  const msgActions = useMemo(() => ({
    myId,
    onAvatarPress: (sender) => openContactProfile(sender),
    onImagePress: (url) => viewImage(url),
    onVideoPress: (url) => viewVideo(url),
    onDocPress: (url) => openAttachment(url),
    onLocationPress: (item) => openLocationMaps(item),
    onAudioPress: (url) => handlePlayAudio(url),
    onAudioRate: (url) => handleAudioRate(url),
    audioRate,
    onViewOnce: async (item) => {
      if (item.viewedOnce) {
        Alert.alert('View once', 'This photo was already opened.');
        return;
      }
      if (item.mediaUrl) viewImage(item.mediaUrl);
      dispatch(updateMessage({
        chatId,
        messageId: item._id,
        updates: { viewedOnce: true, mediaUrl: null, content: 'Photo opened' },
      }));
    },
    onPollVote: async (item, optionIndex) => {
      let poll = {};
      try { poll = typeof item.content === 'string' ? JSON.parse(item.content) : (item.content || {}); } catch (e) {}
      const votes = { ...(poll.votes || {}), [myId]: optionIndex };
      const next = { ...poll, votes };
      const content = JSON.stringify(next);
      dispatch(updateMessage({ chatId, messageId: item._id, updates: { content } }));
      try {
        await dispatch(editMessageAsync({ chatId, messageId: item._id, content }));
      } catch (e) {}
    },
    onLongPress: (item) => {
      setSelectedMessage(item);
      setShowMessageOptions(true);
    },
    onReplyPress: (replyToId) => jumpToMessage(replyToId),
    myId,
    highlightedId,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [otherUser, navigation, chatId, playingUrl, audioRate, myId, dispatch, jumpToMessage, highlightedId]);

  const messageStyles = useMemo(() => ({
    ...styles,
    otherBubble: { ...styles.otherBubble, backgroundColor: colors.incoming },
    ownBubble: { ...styles.ownBubble, backgroundColor: colors.outgoing },
    otherText: { ...styles.otherText, color: colors.text },
    ownText: { ...styles.ownText, color: isDark ? '#E9EDEF' : '#111' },
  }), [colors, isDark]);

  const renderMessage = useCallback(
    ({ item }) => (
      <MessageRow
        item={item}
        isOwn={item.sender?._id === myId || item.senderId === myId}
        playingUrl={playingUrl}
        actions={msgActions}
        styles={messageStyles}
        receiptsOn={user?.readReceipts !== 0 && user?.readReceipts !== false}
      />
    ),
    [myId, playingUrl, msgActions, messageStyles, user?.readReceipts]
  );

  const visibleMessages = useMemo(() => {
    const list = [...(chatMessages || [])].reverse();
    const q = chatSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => {
      const text = previewTextOf(m).toLowerCase();
      return text.includes(q) || String(m.content || '').toLowerCase().includes(q);
    });
  }, [chatMessages, chatSearch]);

  return (
    <KeyboardAvoidingView
      behavior={undefined}
      onLayout={onKeyboardLayout}
      style={[styles.container, { backgroundColor: colors.chatBg }, keyboardOverlap > 0 && { paddingBottom: keyboardOverlap }]}
    >
      {showChatSearch && (
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card || '#fff', paddingHorizontal: 12, paddingVertical: 8 }}>
          <Icon name="search" size={18} color="#667781" />
          <TextInput
            style={{ flex: 1, marginLeft: 8, color: colors.text, fontSize: 15 }}
            value={chatSearch}
            onChangeText={setChatSearch}
            placeholder="Search in chat"
            placeholderTextColor="#8696A0"
            autoFocus
          />
          <TouchableOpacity onPress={() => { setChatSearch(''); setShowChatSearch(false); }}>
            <Icon name="close" size={20} color="#667781" />
          </TouchableOpacity>
        </View>
      )}
      <FlatList
        ref={flatListRef}
        inverted={visibleMessages.length > 0}
        data={visibleMessages}
        renderItem={renderMessage}
        keyExtractor={(item, index) => String(item?._id || item?.id || `msg-${index}`)}
        contentContainerStyle={[
          styles.messagesList,
          visibleMessages.length === 0 && styles.messagesListEmpty,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        initialNumToRender={14}
        maxToRenderPerBatch={8}
        windowSize={7}
        updateCellsBatchingPeriod={80}
        removeClippedSubviews={Platform.OS === 'android'}
        onScrollToIndexFailed={(info) => {
          flatListRef.current?.scrollToOffset?.({
            offset: Math.max(0, (info?.index || 0) * 80),
            animated: true,
          });
          setTimeout(() => {
            try {
              flatListRef.current?.scrollToIndex({
                index: info.index,
                animated: true,
                viewPosition: 0.35,
              });
            } catch (e) {}
          }, 120);
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Icon name="chatbubbles-outline" size={64} color="#ccc" />
            <Text style={styles.emptyText}>No messages yet</Text>
            <Text style={styles.emptySubtext}>Start the conversation!</Text>
          </View>
        }
      />

      {/* Reply/Edit Indicator */}
      {(replyingTo || editingMessage) && (
        <View style={styles.replyEditBar}>
          <View style={styles.replyEditContent}>
            {(statusReply || replyingTo?.statusPreview) && (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                {(statusReply || replyingTo?.statusPreview)?.mediaUrl ? (
                  <Image
                    source={{ uri: toAbsoluteUrl((statusReply || replyingTo.statusPreview).mediaUrl) }}
                    style={{ width: 36, height: 36, borderRadius: 6, marginRight: 8 }}
                  />
                ) : (
                  <View style={{
                    width: 36, height: 36, borderRadius: 6, marginRight: 8,
                    backgroundColor: (statusReply || replyingTo?.statusPreview)?.background || '#075E54',
                  }}
                  />
                )}
                <Text style={[styles.replyEditLabel, { flex: 1 }]} numberOfLines={2}>
                  Status · {(statusReply || replyingTo?.statusPreview)?.fromName || 'Update'}
                </Text>
              </View>
            )}
            <Text style={styles.replyEditLabel}>
              {editingMessage
                ? `Editing: ${previewTextOf(editingMessage)}`
                : `Replying to: ${previewTextOf(replyingTo)}`}
            </Text>
          </View>
          <TouchableOpacity onPress={() => { setReplyingTo(null); setStatusReply(null); setEditingMessage(null); }}>
            <Icon name="close" size={20} color="#666" />
          </TouchableOpacity>
        </View>
      )}

      {/* Message Options Modal */}
      {showMessageOptions && selectedMessage && (
        <View style={styles.messageOptionsModal}>
          <TouchableOpacity style={styles.modalOverlay} onPress={() => setShowMessageOptions(false)} />
          <View style={styles.messageOptionsContent}>
            <View style={styles.reactRow}>
              {['👍', '❤️', '😂', '😮', '😢', '🙏'].map((emoji) => (
                <TouchableOpacity key={emoji} style={styles.reactBtn} onPress={() => handleReaction(selectedMessage, emoji)}>
                  <Text style={styles.reactEmoji}>{emoji}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {(() => {
              const own = String(selectedMessage.sender?._id || selectedMessage.senderId) === String(myId);
              const unseen = selectedMessage.status !== 'read';
              const canEdit = own && unseen && (!selectedMessage.messageType || selectedMessage.messageType === 'text');
              const canDelete = own && unseen;
              return (
                <>
                  {canEdit && (
                    <TouchableOpacity style={styles.optionItem} onPress={() => handleEdit(selectedMessage)}>
                      <Icon name="create-outline" size={22} color="#00A66B" />
                      <Text style={styles.optionText}>Edit</Text>
                    </TouchableOpacity>
                  )}
                  {canDelete && (
                    <TouchableOpacity style={styles.optionItem} onPress={() => handleDelete(selectedMessage)}>
                      <Icon name="trash-outline" size={22} color="#FF3B30" />
                      <Text style={styles.optionText}>Delete</Text>
                    </TouchableOpacity>
                  )}
                </>
              );
            })()}
            <TouchableOpacity style={styles.optionItem} onPress={() => handleReply(selectedMessage)}>
              <Icon name="arrow-undo-outline" size={22} color="#00A66B" />
              <Text style={styles.optionText}>Reply</Text>
            </TouchableOpacity>
            {String(selectedMessage.sender?._id || selectedMessage.senderId) !== String(myId) && (
              <TouchableOpacity style={styles.optionItem} onPress={() => handleReportMessage(selectedMessage)}>
                <Icon name="flag-outline" size={22} color="#FF3B30" />
                <Text style={styles.optionText}>Report</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.optionItem} onPress={() => handleForward(selectedMessage)}>
              <Icon name="arrow-forward-outline" size={22} color="#00A66B" />
              <Text style={styles.optionText}>Forward</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.optionItem}
              onPress={async () => {
                const next = !selectedMessage.isStarred;
                const messageId = selectedMessage._id;
                setShowMessageOptions(false);
                dispatch(updateMessage({
                  chatId,
                  messageId,
                  updates: { isStarred: next },
                }));
                // Keep a local star index so Stars screen works even if the
                // server husk was already claimed/cleared.
                try {
                  const key = '@starred_local';
                  const raw = await AsyncStorage.getItem(key);
                  const list = raw ? JSON.parse(raw) : [];
                  const filtered = (list || []).filter((m) => m?._id !== messageId);
                  if (next) {
                    filtered.unshift({
                      ...selectedMessage,
                      isStarred: true,
                      chatId,
                    });
                  }
                  await AsyncStorage.setItem(key, JSON.stringify(filtered.slice(0, 200)));
                } catch (e) {}
                const result = await dispatch(starMessageAsync({
                  chatId,
                  messageId,
                  isStarred: next,
                }));
                // Keep local star even if server rejects (message may be husk).
                if (starMessageAsync.rejected.match(result)) {
                  // no revert — local star is source of truth for the sender phone
                }
              }}
            >
              <Icon name={selectedMessage.isStarred ? 'star' : 'star-outline'} size={22} color="#F5A623" />
              <Text style={styles.optionText}>{selectedMessage.isStarred ? 'Unstar' : 'Star'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Forward picker — pick a chat to forward the selected message */}
      <Modal
        visible={showForward}
        transparent
        animationType="slide"
        onRequestClose={() => setShowForward(false)}
      >
        <View style={styles.attachOverlay}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setShowForward(false)} />
          <View style={styles.forwardSheet} onStartShouldSetResponder={() => true}>
            <Text style={styles.forwardTitle}>Forward to…</Text>
            <FlatList
              data={(chats || []).filter((c) => String(c._id || c.id) !== String(chatId))}
              keyExtractor={(c) => String(c._id || c.id)}
              style={{ maxHeight: 360 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: c }) => {
                const other = c.participants?.find(
                  (p) => String(p._id || p.id) !== String(myId)
                );
                return (
                  <TouchableOpacity
                    style={styles.forwardItem}
                    onPress={() => handleForwardTo(c)}
                  >
                    <View style={styles.forwardAvatar}>
                      <Text style={styles.forwardAvatarText}>
                        {(other?.fullName || 'U').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <Text style={styles.forwardName}>
                      {other?.fullName || 'Chat'}
                    </Text>
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.forwardEmpty}>No other chats yet. Open another chat first.</Text>
              }
            />
          </View>
        </View>
      </Modal>

      {/* Attachment sheet — Vaarta / WhatsApp-style 4-column grid */}
      <Modal
        visible={showAttach}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAttach(false)}
      >
        <TouchableOpacity
          style={styles.attachOverlay}
          activeOpacity={1}
          onPress={() => setShowAttach(false)}
        >
          <View style={styles.attachSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.attachHandle} />
            <Text style={styles.attachTitle}>Share</Text>
            <View style={styles.attachGrid}>
              {[
                { label: 'Document', icon: 'document-text', color: '#5B6BFF', onPress: handlePickDocument },
                { label: 'Camera', icon: 'camera', color: '#E5395F', onPress: handleCamera },
                { label: 'Gallery', icon: 'images', color: '#9C27B0', onPress: handlePickMedia },
                { label: 'Audio', icon: 'headset', color: '#FF6D00', onPress: handlePickAudio },
                { label: 'Location', icon: 'location', color: '#1FA855', onPress: handleShareLocation },
                { label: 'Contact', icon: 'person', color: '#039BE5', onPress: handleShareContact },
                { label: 'Poll', icon: 'stats-chart', color: '#7E57C2', onPress: handleCreatePoll },
                { label: 'View once', icon: 'eye', color: '#C2185B', onPress: handleViewOnce },
                { label: 'GIF', icon: 'happy', color: '#F9A825', onPress: () => { setShowAttach(false); setShowGifPicker(true); } },
                { label: 'Schedule', icon: 'time', color: '#00897B', onPress: handleScheduleMessage },
              ].map((item) => (
                <TouchableOpacity key={item.label} style={styles.attachOption} onPress={item.onPress} activeOpacity={0.85}>
                  <View style={[styles.attachIcon, { backgroundColor: item.color }]}>
                    <Icon name={item.icon} size={24} color="#fff" />
                  </View>
                  <Text style={styles.attachLabel} numberOfLines={1}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={showContactPick}
        transparent
        animationType="slide"
        onRequestClose={() => setShowContactPick(false)}
      >
        <TouchableOpacity
          style={styles.attachOverlay}
          activeOpacity={1}
          onPress={() => setShowContactPick(false)}
        >
          <View style={styles.forwardSheet}>
            <Text style={styles.forwardTitle}>Share a contact</Text>
            <FlatList
              data={phoneContacts}
              keyExtractor={(c) => c.digits}
              style={{ maxHeight: 360 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: person }) => (
                <TouchableOpacity
                  style={styles.forwardItem}
                  onPress={() => sendContactCard(person)}
                >
                  <View style={styles.forwardAvatar}>
                    <Text style={styles.forwardAvatarText}>
                      {(person.name || 'C').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.forwardName}>{person.name}</Text>
                    <Text style={styles.docHint}>{person.number}</Text>
                  </View>
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <Text style={styles.forwardEmpty}>No contacts with a phone number</Text>
              }
            />
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Location options — Vaarta / WhatsApp-style */}
      <Modal
        visible={showLocOptions}
        transparent
        animationType="slide"
        onRequestClose={() => !locBusy && setShowLocOptions(false)}
      >
        <TouchableOpacity
          style={styles.attachOverlay}
          activeOpacity={1}
          onPress={() => !locBusy && setShowLocOptions(false)}
        >
          <View style={styles.attachSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.attachHandle} />
            <Text style={styles.attachTitle}>Location</Text>
            <TouchableOpacity style={styles.locOption} onPress={sendCurrentLocation} disabled={locBusy}>
              <View style={[styles.attachIcon, { backgroundColor: '#1FA855' }]}>
                {locBusy ? <ActivityIndicator color="#fff" /> : <Icon name="navigate" size={26} color="#fff" />}
              </View>
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={styles.locOptionTitle}>Send current location</Text>
                <Text style={styles.locOptionSub}>One-time pin of where you are now</Text>
              </View>
            </TouchableOpacity>
            <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
              <Text style={styles.locOptionTitle}>Share live location</Text>
              <Text style={styles.locOptionSub}>Pin updates in real time until the timer ends</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10, paddingBottom: 8, paddingTop: 8 }}>
              {[
                { m: 15, label: '15 min' },
                { m: 60, label: '1 hour' },
                { m: 480, label: '8 hours' },
              ].map((o) => (
                <TouchableOpacity
                  key={o.m}
                  style={[styles.liveDurationBtn, locBusy && { opacity: 0.5 }]}
                  onPress={() => shareLiveLocation(o.m)}
                  disabled={locBusy}
                >
                  <Icon name="radio-button-on" size={16} color="#00A5F4" />
                  <Text style={styles.liveDurationText}>{o.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* GIF picker — Tenor + curated fallback + categories */}
      <Modal visible={showGifPicker} transparent animationType="slide" onRequestClose={() => setShowGifPicker(false)}>
        <View style={styles.gifOverlay}>
          <View style={styles.gifSheet}>
            <View style={styles.attachHandle} />
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 8 }}>
              <TextInput
                style={styles.gifSearch}
                placeholder="Search GIFs…"
                placeholderTextColor="#888"
                value={gifQuery}
                onChangeText={(t) => {
                  setGifQuery(t);
                  searchGifs(t);
                }}
                returnKeyType="search"
                onSubmitEditing={() => searchGifs(gifQuery)}
              />
              <TouchableOpacity onPress={() => setShowGifPicker(false)} style={{ marginLeft: 8, padding: 4 }}>
                <Icon name="close" size={26} color="#111" />
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 8 }}>
              {gifCategories().map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.gifChip, gifQuery === c.q && styles.gifChipOn]}
                  onPress={() => {
                    setGifQuery(c.q);
                    searchGifs(c.q);
                  }}
                >
                  <Text style={[styles.gifChipText, gifQuery === c.q && styles.gifChipTextOn]}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {gifLoading && !gifResults.length ? (
              <ActivityIndicator style={{ marginTop: 40 }} color="#00A66B" />
            ) : (
              <FlatList
                data={gifResults}
                numColumns={2}
                keyExtractor={(u, i) => `${u}-${i}`}
                contentContainerStyle={{ padding: 8, paddingBottom: 40 }}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={(
                  <View style={{ padding: 24, alignItems: 'center' }}>
                    <ActivityIndicator color="#00A66B" />
                    <Text style={{ color: '#888', textAlign: 'center', marginTop: 12 }}>
                      Loading GIFs…
                    </Text>
                  </View>
                )}
                renderItem={({ item: u }) => (
                  <TouchableOpacity onPress={() => sendGif(u)} style={{ width: '50%', padding: 4 }}>
                    <Image source={{ uri: u }} style={{ width: '100%', height: 140, borderRadius: 10, backgroundColor: '#eee' }} />
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
        </View>
      </Modal>

      {/* Poll composer — sheet must not dismiss while typing */}
      <Modal visible={showPollModal} transparent animationType="slide" onRequestClose={() => setShowPollModal(false)}>
        <View style={styles.attachOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowPollModal(false)} />
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ justifyContent: 'flex-end', flex: 1 }} pointerEvents="box-none">
            <View style={[styles.attachSheet, { paddingHorizontal: 16 }]}>
              <View style={styles.attachHandle} />
              <Text style={styles.attachTitle}>Create poll</Text>
              <Text style={styles.locOptionSub}>Ask a question with at least two options</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Question"
                placeholderTextColor="#8696A0"
                value={pollQuestion}
                onChangeText={setPollQuestion}
              />
              {pollOptions.map((opt, idx) => (
                <TextInput
                  key={`opt-${idx}`}
                  style={styles.modalInput}
                  placeholder={`Option ${idx + 1}`}
                  placeholderTextColor="#8696A0"
                  value={opt}
                  onChangeText={(t) => {
                    const next = [...pollOptions];
                    next[idx] = t;
                    setPollOptions(next);
                  }}
                />
              ))}
              {pollOptions.length < 4 && (
                <TouchableOpacity
                  style={styles.modalSecondary}
                  onPress={() => setPollOptions((prev) => [...prev, ''])}
                >
                  <Text style={styles.modalSecondaryText}>Add option</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.modalPrimary} onPress={submitPoll}>
                <Text style={styles.modalPrimaryText}>Send poll</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Schedule message */}
      <Modal visible={showScheduleModal} transparent animationType="slide" onRequestClose={() => setShowScheduleModal(false)}>
        <View style={styles.attachOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowScheduleModal(false)} />
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ justifyContent: 'flex-end', flex: 1 }} pointerEvents="box-none">
            <View style={[styles.attachSheet, { paddingHorizontal: 16 }]}>
              <View style={styles.attachHandle} />
              <Text style={styles.attachTitle}>Schedule message</Text>
              <Text style={styles.locOptionSub}>Message sends while Vymera can run in the background</Text>
              <TextInput
                style={[styles.modalInput, { minHeight: 80, textAlignVertical: 'top' }]}
                placeholder="Type the message to send later"
                placeholderTextColor="#8696A0"
                value={scheduleText}
                onChangeText={setScheduleText}
                multiline
              />
              {[
                { label: 'In 5 minutes', at: () => Date.now() + 5 * 60 * 1000, when: 'in 5 minutes' },
                { label: 'In 1 hour', at: () => Date.now() + 60 * 60 * 1000, when: 'in about 1 hour' },
                { label: 'Tomorrow 9 AM', at: () => {
                  const d = new Date();
                  d.setDate(d.getDate() + 1);
                  d.setHours(9, 0, 0, 0);
                  return d.getTime();
                }, when: 'tomorrow at 9 AM' },
              ].map((opt) => (
                <TouchableOpacity
                  key={opt.label}
                  style={styles.modalSecondary}
                  onPress={() => confirmSchedule(opt.at(), opt.when)}
                >
                  <Icon name="time-outline" size={18} color="#00A66B" />
                  <Text style={[styles.modalSecondaryText, { marginLeft: 8 }]}>{opt.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Media compose preview — WhatsApp-style full screen */}
      <Modal
        visible={!!pendingMedia}
        transparent={false}
        animationType="slide"
        onRequestClose={() => setPendingMedia(null)}
      >
        <View style={styles.previewScreen}>
          <View style={styles.previewTopBar}>
            <TouchableOpacity onPress={() => setPendingMedia(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Icon name="close" size={28} color="#fff" />
            </TouchableOpacity>
          </View>
          {pendingMedia?.messageType === 'video' ? (
            <Video
              source={{ uri: pendingMedia.uri }}
              style={styles.previewMedia}
              useNativeControls
              resizeMode="contain"
            />
          ) : (
            <Image
              source={{ uri: pendingMedia?.uri }}
              style={styles.previewMedia}
              resizeMode="contain"
            />
          )}
          <View style={styles.previewCaptionBar}>
            <TextInput
              style={styles.previewCaptionInput}
              value={mediaCaption}
              onChangeText={setMediaCaption}
              placeholder="Add a caption..."
              placeholderTextColor="#999"
              multiline
            />
            <TouchableOpacity style={styles.previewSend} onPress={handleSendPendingMedia}>
              <Icon name="send" size={24} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <InAppCamera
        visible={showInAppCamera}
        onClose={() => setShowInAppCamera(false)}
        onCapture={(shot) => {
          setShowInAppCamera(false);
          queueMediaPreview({
            uri: shot.uri,
            mimeType: shot.mimeType,
            type: shot.type === 'video' ? 'video' : 'image',
            fileName: shot.fileName,
            duration: shot.duration,
          }, true);
        }}
      />
      <View style={[styles.inputContainer, { paddingBottom: 8, backgroundColor: colors.inputBar }]}>
        <Tap
          style={styles.attachButton}
          onPress={() => setShowAttach(true)}
        >
          <Icon name="attach" size={24} color="#54656F" />
        </Tap>

        {isRecording ? (
          <View style={styles.recordBar}>
            <Tap onPress={handleCancelRecording} style={styles.attachButton}>
              <Icon name="trash-outline" size={22} color="#FF3B30" />
            </Tap>
            <View style={styles.recordingDot} />
            <Text style={styles.recordingText}>{recordingDuration}s</Text>
            <Text style={styles.recordHint}>Tap send, or trash to cancel</Text>
          </View>
        ) : (
          <TextInput
            style={[styles.input, { backgroundColor: colors.input, color: colors.text }]}
            value={message}
            onChangeText={setMessage}
            placeholder={editingMessage ? 'Edit message...' : replyingTo ? 'Reply...' : 'Type a message...'}
            placeholderTextColor="#8696A0"
            multiline
          />
        )}

        {isRecording ? (
          <Tap style={styles.sendButton} onPress={handleStopRecording}>
            <Icon name="send" size={22} color="#fff" />
          </Tap>
        ) : message.trim() ? (
          <Tap style={styles.sendButton} onPress={handleSendMessage}>
            <Icon name="send" size={22} color="#fff" />
          </Tap>
        ) : (
          <Tap style={styles.sendButton} onPress={handleStartRecording}>
            <Icon name="mic" size={22} color="#fff" />
          </Tap>
        )}
      </View>
      {!keyboardOpen && <View style={{ height: insets.bottom, backgroundColor: colors.inputBar }} />}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    // WhatsApp chat wallpaper tone
    backgroundColor: '#ECE5DD',
  },
  messagesListEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  messagesList: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  messageContainer: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  ownMessage: {
    justifyContent: 'flex-end',
  },
  otherMessage: {
    justifyContent: 'flex-start',
  },
  messageAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 8,
    overflow: 'hidden',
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
    fontSize: 14,
    fontWeight: 'bold',
  },
  messageBubble: {
    maxWidth: '75%',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 1,
    elevation: 1,
  },
  ownBubble: {
    // WhatsApp outgoing bubble green
    backgroundColor: '#DCF8C6',
    marginLeft: 'auto',
    borderTopRightRadius: 2,
  },
  otherBubble: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 2,
  },
  mediaBubble: {
    // WhatsApp media bubbles: edge-to-edge image/map with minimal margin
    paddingHorizontal: 3,
    paddingVertical: 3,
  },
  highlightedBubble: {
    borderWidth: 2,
    borderColor: '#00A66B',
    backgroundColor: '#E7F8EF',
  },
  messageText: {
    fontSize: 16,
    marginBottom: 4,
  },
  ownText: {
    color: '#111',
  },
  otherText: {
    color: '#111',
  },
  messageImage: {
    width: 240,
    height: 200,
    borderRadius: 10,
    marginBottom: 4,
    backgroundColor: '#d8d8d8',
  },
  audioMessage: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
  },
  audioDuration: {
    marginLeft: 8,
    fontSize: 14,
  },
  audioRate: {
    marginLeft: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(0,166,107,0.12)',
  },
  audioRateText: {
    color: '#00A66B',
    fontSize: 12,
    fontWeight: '700',
  },
  messageTime: {
    fontSize: 10,
    opacity: 0.9,
    color: '#8696A0',
    marginRight: 4,
  },
  messageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  encryptedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  encryptedIcon: {
    fontSize: 10,
    marginRight: 2,
  },
  encryptedText: {
    fontSize: 10,
    color: '#34C759',
  },
  statusIcon: {
    fontSize: 12,
    marginLeft: 4,
  },
  replyPreview: {
    backgroundColor: 'rgba(0,0,0,0.05)',
    padding: 8,
    borderRadius: 8,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#00A66B',
  },
  replyText: {
    fontSize: 12,
    color: '#666',
  },
  replyName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#00A66B',
    marginBottom: 2,
  },
  forwardedLabel: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#667781',
    marginBottom: 4,
  },
  reactionsContainer: {
    flexDirection: 'row',
    marginTop: 4,
    flexWrap: 'wrap',
  },
  reactionBadge: {
    backgroundColor: '#f0f0f0',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  reactionEmoji: {
    fontSize: 14,
    marginRight: 2,
  },
  reactionCount: {
    fontSize: 12,
    color: '#666',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 8,
    paddingTop: 6,
    backgroundColor: '#F0F2F5',
    zIndex: 5,
    elevation: 8,
  },
  attachButton: {
    padding: 8,
  },
  input: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 6,
    maxHeight: 120,
    fontSize: 16,
    color: '#111',
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A66B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 4,
  },
  recordingDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FF3B30',
    marginRight: 8,
  },
  recordHint: {
    flex: 1,
    color: '#667781',
    fontSize: 13,
  },
  recordButton: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 8,
  },
  recording: {
    backgroundColor: '#FF3B30',
  },
  recordingIndicator: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#fff',
    marginRight: 8,
  },
  recordingText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
  },
  emptyText: {
    fontSize: 18,
    color: '#999',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#ccc',
    marginTop: 4,
  },
  replyEditBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#f0f0f0',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  replyEditContent: {
    flex: 1,
  },
  replyEditLabel: {
    fontSize: 14,
    color: '#666',
  },
  messageOptionsModal: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  messageOptionsContent: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 8,
    width: '80%',
    maxWidth: 320,
  },
  reactRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  reactBtn: { padding: 4 },
  reactEmoji: { fontSize: 24 },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  optionText: {
    fontSize: 16,
    marginLeft: 12,
    color: '#333',
  },
  emoji: {
    fontSize: 24,
    width: 24,
    textAlign: 'center',
  },
  replyIndicator: {
    backgroundColor: 'rgba(0,0,0,0.05)',
    padding: 8,
    borderRadius: 4,
    marginBottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  replyText: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
  },
  videoThumb: {
    flex: 1,
    width: '100%',
    minHeight: 180,
    backgroundColor: '#111B21',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoThumbLabel: {
    color: '#fff',
    marginTop: 6,
    fontSize: 13,
    fontWeight: '600',
  },
  messageVideo: {
    width: 220,
    height: 160,
    borderRadius: 8,
    marginBottom: 4,
    backgroundColor: '#000',
  },
  docMessage: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 6,
    minWidth: 200,
  },
  docIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  docName: {
    fontSize: 14,
    fontWeight: '600',
  },
  docHint: {
    fontSize: 11,
    color: '#8696A0',
    marginTop: 2,
  },
  pollOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.04)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
  },
  pollOptionOn: {
    backgroundColor: 'rgba(0,166,107,0.18)',
    borderWidth: 1,
    borderColor: '#00A66B',
  },
  pollOptionText: {
    flex: 1,
    fontSize: 14,
    marginRight: 8,
  },
  callLogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
  },
  callLogTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 220,
    paddingVertical: 4,
  },
  contactAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A66B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactAvatarText: { color: '#fff', fontWeight: '800', fontSize: 18 },
  contactName: { fontSize: 15, fontWeight: '700' },
  contactNumber: { fontSize: 13, color: '#667781', marginTop: 2 },
  contactActions: { flexDirection: 'row', marginTop: 8 },
  contactAction: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 14,
    paddingVertical: 2,
  },
  contactActionText: { color: '#00A66B', fontWeight: '700', fontSize: 12, marginLeft: 4 },
  attachOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  attachSheet: {
    backgroundColor: '#F7F8FA',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingBottom: 28,
    paddingHorizontal: 12,
  },
  attachHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D7DB',
    marginBottom: 10,
  },
  attachTitle: {
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: '#54656F',
    marginBottom: 14,
  },
  attachGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
  },
  previewScreen: {
    flex: 1,
    backgroundColor: '#000',
  },
  previewTopBar: {
    paddingTop: 40,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  previewMedia: {
    flex: 1,
    width: '100%',
    minHeight: 320,
    backgroundColor: '#000',
  },
  previewCaptionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    backgroundColor: '#1c1c1e',
  },
  previewCaptionInput: {
    flex: 1,
    backgroundColor: '#2c2c2e',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: '#fff',
    maxHeight: 100,
    marginRight: 10,
  },
  previewSend: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  attachOption: {
    width: '25%',
    alignItems: 'center',
    marginBottom: 18,
  },
  attachIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  attachLabel: {
    fontSize: 12,
    color: '#3B4A54',
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  locationImage: {
    width: 240,
    height: 140,
    borderRadius: 8,
    backgroundColor: '#d7e6d4',
  },
  mapFrame: {
    width: 240,
    height: 140,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#c5d5c3',
  },
  mapFallback: { alignItems: 'center', justifyContent: 'center' },
  mapFallbackText: { color: '#075E54', marginTop: 6, fontWeight: '600' },
  mapStrip: {
    width: 240,
    height: 140,
    borderRadius: 8,
    overflow: 'hidden',
    flexDirection: 'row',
    backgroundColor: '#d7e6d4',
  },
  mapTile: {
    width: 80,
    height: 140,
  },
  locationPin: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationPinGraphic: {
    alignItems: 'center',
    transform: [{ translateY: -14 }],
  },
  locationPinHead: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#E53935',
    borderWidth: 2,
    borderColor: '#fff',
    marginTop: -18,
  },
  locationPinStem: {
    width: 3,
    height: 12,
    backgroundColor: '#E53935',
    marginTop: -2,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    paddingHorizontal: 6,
  },
  locationLabel: {
    fontSize: 11,
    color: '#8696A0',
    marginLeft: 4,
  },
  modalInput: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E9EDEF',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginHorizontal: 4,
    marginBottom: 10,
    fontSize: 16,
    color: '#111',
  },
  modalPrimary: {
    backgroundColor: '#00A66B',
    borderRadius: 12,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  modalPrimaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  modalSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    minHeight: 46,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E9EDEF',
  },
  modalSecondaryText: { color: '#00A66B', fontWeight: '700', fontSize: 15 },
  locOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  locOptionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  locOptionSub: {
    fontSize: 13,
    color: '#777',
    marginTop: 2,
  },
  liveDurationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#00A5F4',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    margin: 6,
  },
  liveDurationText: { color: '#00A5F4', fontWeight: '600', marginLeft: 6 },
  gifOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  gifSheet: {
    height: '78%',
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 10,
  },
  gifSearch: {
    flex: 1, borderWidth: 1, borderColor: '#ddd', borderRadius: 20,
    paddingHorizontal: 14, paddingVertical: 8, color: '#111', backgroundColor: '#F0F2F5',
  },
  gifChip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16,
    backgroundColor: '#F0F2F5', marginRight: 8,
  },
  gifChipOn: { backgroundColor: '#E8F5E9' },
  gifChipText: { color: '#54656F', fontWeight: '700', fontSize: 13 },
  gifChipTextOn: { color: '#00A66B' },
  forwardSheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  forwardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000',
    marginBottom: 12,
    paddingHorizontal: 8,
  },
  forwardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  forwardAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  forwardAvatarText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  forwardName: {
    fontSize: 16,
    color: '#000',
  },
  forwardEmpty: {
    textAlign: 'center',
    color: '#999',
    paddingVertical: 20,
  },
});

export default ChatScreen;
