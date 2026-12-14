import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  Pressable,
  TouchableOpacity,
  Alert,
  StatusBar,
  FlatList,
  Modal,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { createChatAsync, sendMessageAsync } from '../../redux/slices/chatSlice';
import { useDispatch, useSelector } from 'react-redux';
import { Video } from 'expo-av';
import { toAbsoluteUrl } from '../../utils/media';
import {
  markStatusViewed,
  getStatusViewers,
  deleteStatus,
  tagStatus,
  reactToStatus,
  getStatusReactions,
} from '../../services/statusService';
import { playStatusTune, stopStatusTune } from '../../utils/statusAudio';
import { resolveStatusMediaUri } from '../../utils/statusMediaCache';

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏', '😍', '😡'];

/**
 * WhatsApp-style status viewer: progress, tag, reply-with-preview, emoji reactions.
 */
const StatusViewerScreen = ({ route, navigation }) => {
  const { name, avatar, userId, statuses = [], mine } = route.params || {};
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const { chats } = useSelector((state) => state.chat);
  const myId = user?._id || user?.id;
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [muted, setMuted] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [showReact, setShowReact] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [mediaReady, setMediaReady] = useState(false);
  const [cachedUri, setCachedUri] = useState(null);
  const [sending, setSending] = useState(false);
  const songRef = useRef(null);
  const videoRef = useRef(null);
  const timer = useRef(null);
  const advanced = useRef(false);
  const hold = useRef(false);
  const current = statuses[index];
  const contacts = (chats || []).map((chat) => {
    const other = (chat.participants || []).find((p) => (p._id || p.id) !== myId);
    return other ? { id: other._id || other.id, name: other.fullName || 'Contact' } : null;
  }).filter((p) => p && p.id && p.id !== myId);

  useEffect(() => {
    if (!current || mine) return undefined;
    markStatusViewed(current.id).catch(() => {});
    return undefined;
  }, [current?.id, mine]);

  useEffect(() => {
    setMediaReady(false);
    setProgress(0);
    setCachedUri(null);
    advanced.current = false;
    hold.current = false;
    setReplyOpen(false);
    setReplyText('');
    setShowReact(false);
  }, [current?.id]);

  useEffect(() => {
    if (!current?.mediaUrl) {
      setCachedUri(null);
      return undefined;
    }
    let alive = true;
    (async () => {
      const local = await resolveStatusMediaUri(current.mediaUrl);
      if (alive) setCachedUri(local || toAbsoluteUrl(current.mediaUrl));
    })();
    return () => { alive = false; };
  }, [current?.id, current?.mediaUrl]);

  useEffect(() => {
    if (!current) return undefined;
    let alive = true;
    (async () => {
      await stopStatusTune();
      songRef.current = null;
      if (!current.audioUrl || muted || !mediaReady || replyOpen) return;
      try {
        const sound = await playStatusTune(toAbsoluteUrl(current.audioUrl), { loop: true });
        if (!alive) {
          await stopStatusTune();
          return;
        }
        songRef.current = sound;
      } catch (e) {}
    })();
    return () => {
      alive = false;
      stopStatusTune();
      songRef.current = null;
    };
  }, [current?.id, current?.audioUrl, muted, mediaReady, replyOpen]);

  const storyMs = (item) => {
    if (!item) return 5000;
    if (item.type === 'image' || item.type === 'text') return 5000;
    const seconds = Number(item.duration) || 0;
    if (seconds > 0) return Math.min(30, Math.max(1, seconds)) * 1000;
    return 15000;
  };

  const advance = () => {
    if (hold.current || replyOpen || showTags || showReact) return;
    if (index < statuses.length - 1) setIndex(index + 1);
    else navigation.goBack();
  };

  useEffect(() => {
    if (!current || current.type === 'video') return undefined;
    if (current.type === 'image' && !mediaReady) return undefined;
    if (replyOpen || showTags || showReact) return undefined;
    const ms = storyMs(current);
    const started = Date.now();
    setProgress(0);
    timer.current = setInterval(() => {
      if (hold.current) return;
      const ratio = Math.min(1, (Date.now() - started) / ms);
      setProgress(ratio);
      if (ratio >= 1) {
        clearInterval(timer.current);
        advance();
      }
    }, 40);
    return () => clearInterval(timer.current);
  }, [index, current?.id, current?.type, mediaReady, replyOpen, showTags, showReact]);

  useEffect(() => {
    if (current?.type === 'text') setMediaReady(true);
  }, [current?.id, current?.type]);

  const go = (dir) => {
    if (replyOpen || showTags || showReact) return;
    const next = index + dir;
    if (next < 0) return;
    if (next >= statuses.length) {
      navigation.goBack();
      return;
    }
    setIndex(next);
  };

  const showSeen = async () => {
    if (!mine || !current) return;
    try {
      const [views, reacts] = await Promise.all([
        getStatusViewers(current.id),
        getStatusReactions(current.id).catch(() => ({ reactions: [] })),
      ]);
      const names = (views.viewers || []).map((v) => v.user?.fullName).filter(Boolean);
      const reactLines = (reacts.reactions || []).map((r) => `${r.emoji} ${r.user?.fullName || ''}`);
      Alert.alert(
        'Status activity',
        [
          names.length ? `Seen by\n${names.join('\n')}` : 'No views yet',
          reactLines.length ? `\nReactions\n${reactLines.join('\n')}` : '',
        ].join('\n').trim()
      );
    } catch (e) {
      Alert.alert('Seen by', 'Could not load viewers.');
    }
  };

  const statusPreviewPayload = () => ({
    statusId: current.id,
    type: current.type,
    text: current.text || current.caption || '',
    mediaUrl: current.mediaUrl || '',
    background: current.background || '#075E54',
    fromName: name || 'Status',
    fromId: userId || '',
    fromAvatar: avatar || '',
  });

  const deliverStatusNote = async (peerId, text) => {
    const result = await dispatch(createChatAsync(peerId));
    if (!createChatAsync.fulfilled.match(result)) {
      throw new Error(result?.payload || 'Could not open chat');
    }
    const chat = result.payload;
    const preview = statusPreviewPayload();
    const label = preview.type === 'image'
      ? 'Photo'
      : preview.type === 'video'
        ? 'Video'
        : (preview.text || 'Status');
    const sent = await dispatch(sendMessageAsync({
      chatId: chat._id || chat.id,
      content: text,
      messageType: 'text',
      recipientId: peerId,
      replyToContent: label,
      replySenderName: preview.fromName || 'Status',
      mediaMetadata: { statusReply: preview },
    }));
    if (sendMessageAsync.rejected.match(sent) && sent.payload !== 'offline') {
      throw new Error(sent.payload || 'Could not send');
    }
    return chat;
  };

  const openReply = () => {
    if (!userId || mine) return;
    hold.current = true;
    setReplyOpen(true);
  };

  const sendReply = async () => {
    if (!userId || !current || sending) return;
    const text = replyText.trim();
    if (!text) {
      Alert.alert('Reply', 'Type a message or pick an emoji reaction.');
      return;
    }
    setSending(true);
    try {
      const chat = await deliverStatusNote(userId, text);
      navigation.replace('Chat', {
        chatId: chat._id || chat.id,
        otherUser: { _id: userId, id: userId, fullName: name, profilePicture: avatar },
      });
    } catch (e) {
      Alert.alert('Reply', e.message || 'Could not send reply');
    } finally {
      setSending(false);
    }
  };

  const sendEmoji = async (emoji) => {
    if (!current || mine) return;
    setShowReact(false);
    try {
      await reactToStatus(current.id, emoji);
      const chat = await deliverStatusNote(userId, emoji);
      navigation.replace('Chat', {
        chatId: chat._id || chat.id,
        otherUser: { _id: userId, id: userId, fullName: name, profilePicture: avatar },
      });
    } catch (e) {
      Alert.alert('Reaction', e.message || 'Could not react');
    }
  };

  const tagPerson = async (person) => {
    if (!current) return;
    setShowTags(false);
    try {
      await tagStatus(current.id, person.id);
      await deliverStatusNote(person.id, 'Tagged you in a status');
      Alert.alert('Tagged', `${person.name} will see this status, with your name on it.`);
    } catch (e) {
      Alert.alert('Tag', e?.response?.data?.message || e.message || 'Could not tag that person.');
    }
  };

  const remove = () => {
    if (!current) return;
    Alert.alert('Delete status', 'This update will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteStatus(current.id);
            navigation.goBack();
          } catch (e) {
            Alert.alert('Status', 'Could not delete this status.');
          }
        },
      },
    ]);
  };

  if (!current) {
    return <View style={styles.empty} />;
  }

  const mediaUri = cachedUri || (current.mediaUrl ? toAbsoluteUrl(current.mediaUrl) : null);
  const previewLabel = current.type === 'image'
    ? '📷 Photo'
    : current.type === 'video'
      ? '🎬 Video'
      : (current.text || current.caption || 'Status');

  return (
    <View style={[styles.screen, { backgroundColor: current.type === 'text' ? (current.background || '#075E54') : '#000' }]}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.bars, { top: insets.top + 8 }]}>
        {statuses.map((s, i) => (
          <View key={s.id} style={styles.barTrack}>
            <View style={[styles.barFill, { width: i < index ? '100%' : i === index ? `${Math.round(progress * 100)}%` : '0%' }]} />
          </View>
        ))}
      </View>
      <View style={[styles.top, { top: insets.top + 18 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Icon name="arrow-back" size={26} color="#fff" />
        </TouchableOpacity>
        {avatar ? (
          <Image source={{ uri: toAbsoluteUrl(avatar) }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.fallback]}>
            <Text style={styles.initial}>{(name || '?').charAt(0)}</Text>
          </View>
        )}
        <Text style={styles.name} numberOfLines={1}>{name || 'Status'}</Text>
        {mine && (
          <TouchableOpacity onPress={remove}>
            <Icon name="trash-outline" size={22} color="#fff" />
          </TouchableOpacity>
        )}
      </View>

      {current.type === 'video' && mediaUri ? (
        <View style={styles.mediaBox}>
          <Video
            ref={videoRef}
            source={{ uri: mediaUri }}
            style={styles.photo}
            resizeMode="contain"
            shouldPlay={mediaReady && !hold.current && !replyOpen}
            isLooping={false}
            progressUpdateIntervalMillis={80}
            isMuted={muted || !!current.audioUrl}
            onLoad={() => setMediaReady(true)}
            onReadyForDisplay={() => setMediaReady(true)}
            onPlaybackStatusUpdate={(st) => {
              if (!st?.isLoaded) return;
              if (!mediaReady) setMediaReady(true);
              const total = st.durationMillis
                || (Number(current.duration) > 0 ? Number(current.duration) * 1000 : 0);
              if (total > 0 && !hold.current && !replyOpen) {
                setProgress(Math.min(1, (st.positionMillis || 0) / total));
              }
              if (st.didJustFinish && !advanced.current && !replyOpen) {
                advanced.current = true;
                advance();
              }
            }}
          />
          {!mediaReady && (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator size="large" color="#fff" />
            </View>
          )}
        </View>
      ) : current.type === 'image' && mediaUri ? (
        <View style={styles.mediaBox}>
          <Image
            source={{ uri: mediaUri }}
            style={styles.photo}
            resizeMode="contain"
            onLoad={() => setMediaReady(true)}
            onError={() => setMediaReady(true)}
          />
          {!mediaReady && (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator size="large" color="#fff" />
            </View>
          )}
        </View>
      ) : (
        <View style={styles.textWrap}>
          <Text style={styles.statusText}>{current.text}</Text>
        </View>
      )}
      {(current.mentions || []).length > 0 && (
        <Text style={[styles.tagLine, { top: insets.top + 70 }]}>
          {(current.mentions || []).some((m) => m.you)
            ? `${(current.mentions.find((m) => m.you)?.by?.fullName) || name} tagged you`
            : `Tagged ${(current.mentions || []).map((m) => m.user?.fullName).filter(Boolean).join(', ')}`}
        </Text>
      )}
      {!!current.caption && current.type !== 'text' && (
        <Text style={[styles.caption, { bottom: insets.bottom + (replyOpen ? 160 : 72) }]}>{current.caption}</Text>
      )}

      {!replyOpen && (
        <>
          <Pressable
            style={styles.left}
            onPress={() => go(-1)}
            onLongPress={() => { hold.current = true; }}
            onPressOut={() => { hold.current = false; }}
          />
          <Pressable
            style={styles.right}
            onPress={() => go(1)}
            onLongPress={() => { hold.current = true; }}
            onPressOut={() => { hold.current = false; }}
          />
        </>
      )}

      <TouchableOpacity style={[styles.mute, { top: insets.top + 64 }]} onPress={() => setMuted((v) => !v)}>
        <Icon name={muted ? 'volume-mute' : 'volume-high'} size={22} color="#fff" />
      </TouchableOpacity>

      {!replyOpen && (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
          {mine ? (
            <>
              <TouchableOpacity onPress={() => setShowTags(true)} style={styles.replyBtn}>
                <Icon name="pricetag-outline" size={18} color="#fff" />
                <Text style={styles.seenText}>Tag</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={showSeen} style={styles.seenBtn}>
                <Icon name="eye-outline" size={18} color="#fff" />
                <Text style={styles.seenText}>Seen by</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity onPress={() => setShowReact(true)} style={styles.replyBtn}>
                <Text style={{ fontSize: 16 }}>😊</Text>
                <Text style={styles.seenText}>React</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setShowTags(true)} style={styles.replyBtn}>
                <Icon name="pricetag-outline" size={18} color="#fff" />
                <Text style={styles.seenText}>Tag</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={openReply} style={styles.replyBtn}>
                <Icon name="chatbubble-outline" size={18} color="#fff" />
                <Text style={styles.seenText}>Reply</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      {replyOpen && (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.replyDock, { paddingBottom: insets.bottom + 8 }]}
        >
          <View style={styles.previewCard}>
            {current.type === 'image' && mediaUri ? (
              <Image source={{ uri: mediaUri }} style={styles.previewThumb} />
            ) : current.type === 'text' ? (
              <View style={[styles.previewThumb, { backgroundColor: current.background || '#075E54', alignItems: 'center', justifyContent: 'center' }]}>
                <Text style={{ color: '#fff', fontSize: 10 }} numberOfLines={3}>{current.text}</Text>
              </View>
            ) : (
              <View style={[styles.previewThumb, { backgroundColor: '#222', alignItems: 'center', justifyContent: 'center' }]}>
                <Icon name="videocam" size={18} color="#fff" />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.previewName}>Replying to {name}</Text>
              <Text style={styles.previewText} numberOfLines={2}>{previewLabel}</Text>
            </View>
            <TouchableOpacity onPress={() => { setReplyOpen(false); hold.current = false; }}>
              <Icon name="close" size={20} color="#fff" />
            </TouchableOpacity>
          </View>
          <View style={styles.replyRow}>
            <TextInput
              style={styles.replyInput}
              value={replyText}
              onChangeText={setReplyText}
              placeholder="Reply…"
              placeholderTextColor="#aaa"
              autoFocus
            />
            <TouchableOpacity style={styles.replySend} onPress={sendReply} disabled={sending}>
              {sending ? <ActivityIndicator color="#fff" /> : <Icon name="send" size={18} color="#fff" />}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      )}

      <Modal visible={showTags} transparent animationType="slide" onRequestClose={() => setShowTags(false)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowTags(false)} />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Tag a contact</Text>
            <Text style={{ color: '#667', marginBottom: 8, fontSize: 13 }}>
              They’ll be notified and can see this status — like WhatsApp.
            </Text>
            {contacts.length === 0 ? (
              <Text style={{ color: '#667', paddingVertical: 12 }}>No chats yet — start a chat first, then tag.</Text>
            ) : (
              <FlatList
                data={contacts}
                keyExtractor={(p) => p.id}
                style={{ maxHeight: 280 }}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item: person }) => (
                  <TouchableOpacity style={styles.tagRow} onPress={() => tagPerson(person)}>
                    <Text style={styles.tagName}>{person.name}</Text>
                    <Icon name="pricetag-outline" size={18} color="#00A66B" />
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={showReact} transparent animationType="fade" onRequestClose={() => setShowReact(false)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowReact(false)} />
          <View style={styles.reactSheet}>
            <Text style={styles.sheetTitle}>React</Text>
            <View style={styles.reactRow}>
              {REACTIONS.map((e) => (
                <TouchableOpacity key={e} style={styles.reactBtn} onPress={() => sendEmoji(e)}>
                  <Text style={{ fontSize: 28 }}>{e}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  empty: { flex: 1, backgroundColor: '#000' },
  bars: { position: 'absolute', left: 8, right: 8, flexDirection: 'row', zIndex: 3 },
  barTrack: { flex: 1, height: 3, backgroundColor: 'rgba(255,255,255,0.35)', marginHorizontal: 2, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: '#fff' },
  top: { position: 'absolute', left: 12, right: 12, zIndex: 3, flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 36, height: 36, borderRadius: 18, marginHorizontal: 10 },
  fallback: { backgroundColor: '#00A66B', alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#fff', fontWeight: '700' },
  name: { color: '#fff', fontSize: 16, fontWeight: '700', flex: 1 },
  mediaBox: { flex: 1, width: '100%', backgroundColor: '#000' },
  photo: { flex: 1, width: '100%' },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  textWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  statusText: { color: '#fff', fontSize: 30, textAlign: 'center', fontWeight: '600' },
  caption: { position: 'absolute', left: 20, right: 20, color: '#fff', textAlign: 'center', fontSize: 16 },
  left: { position: 'absolute', left: 0, top: 80, bottom: 80, width: '35%', zIndex: 2 },
  right: { position: 'absolute', right: 0, top: 80, bottom: 80, width: '65%', zIndex: 2 },
  tagLine: { position: 'absolute', left: 16, right: 16, color: '#fff', fontWeight: '700', zIndex: 3 },
  mute: { position: 'absolute', right: 16, zIndex: 4, backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 18, padding: 8 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', zIndex: 3, flexWrap: 'wrap' },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  reactSheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  tagRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tagName: { fontSize: 16, flex: 1, marginRight: 8 },
  seenBtn: { flexDirection: 'row', alignItems: 'center', padding: 10 },
  replyBtn: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 24, paddingHorizontal: 14, paddingVertical: 8, marginHorizontal: 4, marginVertical: 4 },
  seenText: { color: '#fff', marginLeft: 8, fontSize: 14 },
  replyDock: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 6, paddingHorizontal: 10 },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 12,
    padding: 8,
    marginBottom: 8,
  },
  previewThumb: { width: 44, height: 44, borderRadius: 8, marginRight: 10, overflow: 'hidden' },
  previewName: { color: '#00A66B', fontWeight: '700', fontSize: 12 },
  previewText: { color: '#fff', fontSize: 13, marginTop: 2 },
  replyRow: { flexDirection: 'row', alignItems: 'center' },
  replyInput: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginRight: 8,
    color: '#111',
  },
  replySend: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A66B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  reactBtn: { padding: 10 },
});

export default StatusViewerScreen;
