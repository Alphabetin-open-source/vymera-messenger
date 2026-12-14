import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Image,
  Alert,
  TextInput,
  Modal,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useDispatch, useSelector } from 'react-redux';
import { getChatsAsync } from '../../redux/slices/chatSlice';
import Icon from 'react-native-vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { Audio, Video } from 'expo-av';
import { useTheme } from '../../context/ThemeContext';
import { toAbsoluteUrl } from '../../utils/media';
import { uploadMedia } from '../../services/mediaService';
import { getStatuses, createStatus, deleteStatus } from '../../services/statusService';
import { listChannels, joinChannel, createChannel } from '../../services/channelService';
import InAppCamera from '../../components/InAppCamera';
import StatusSongPicker from '../../components/StatusSongPicker';
import StatusVideoTrim from '../../components/StatusVideoTrim';
import { playStatusTune, stopStatusTune } from '../../utils/statusAudio';

const COLORS = ['#075E54', '#128C7E', '#00A66B', '#1E88E5', '#7C4DFF', '#E91E63', '#FF6D00', '#111B21'];
const TEMPLATES = [
  { id: 'classic', label: 'Classic', color: '#075E54', size: 28 },
  { id: 'bold', label: 'Bold', color: '#111B21', size: 34 },
  { id: 'sunset', label: 'Sunset', color: '#E91E63', size: 30 },
  { id: 'ocean', label: 'Ocean', color: '#1E88E5', size: 28 },
  { id: 'gold', label: 'Gold', color: '#FF6D00', size: 32 },
];
const FONT_SIZES = [24, 28, 34];

const durationSeconds = async (uri) => {
  try {
    const { sound, status } = await Audio.Sound.createAsync({ uri }, { shouldPlay: false });
    const ms = status?.durationMillis || 0;
    await sound.unloadAsync();
    return ms / 1000;
  } catch (e) {
    return 0;
  }
};

const StatusScreen = ({ navigation }) => {
  const { colors } = useTheme();
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const { chats } = useSelector((state) => state.chat);
  const myId = user?._id || user?.id;
  const [mine, setMine] = useState([]);
  const [updates, setUpdates] = useState([]);
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [composer, setComposer] = useState(false);
  const [text, setText] = useState('');
  const [bg, setBg] = useState(COLORS[0]);
  const [fontSize, setFontSize] = useState(28);
  const [posting, setPosting] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [inAppCamera, setInAppCamera] = useState(false);
  const [draft, setDraft] = useState(null);
  const [song, setSong] = useState(null);
  const [tagged, setTagged] = useState([]);
  const [showTags, setShowTags] = useState(false);
  const [showSongs, setShowSongs] = useState(false);
  const [trimVideo, setTrimVideo] = useState(null); // { uri, duration }
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [channelName, setChannelName] = useState('');
  const [channelPurpose, setChannelPurpose] = useState('');
  const [channelCategory, setChannelCategory] = useState('Updates');
  const [creatingChannel, setCreatingChannel] = useState(false);

  const contacts = (chats || []).map((chat) => {
    const other = (chat.participants || []).find((p) => (p._id || p.id) !== myId);
    return other ? { id: other._id || other.id, name: other.fullName || 'Contact', avatar: other.profilePicture } : null;
  }).filter((p) => p && p.id);

  const load = useCallback(async () => {
    try {
      const res = await getStatuses();
      setMine(res.mine || []);
      setUpdates(res.updates || []);
    } catch (e) {
      setMine([]);
      setUpdates([]);
    }
    try {
      const ch = await listChannels();
      setChannels(ch.channels || []);
    } catch (e) {
      setChannels([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    dispatch(getChatsAsync());
    load();
  }, [dispatch, load]));

  React.useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Vymera',
      headerTitleStyle: { fontWeight: '800', fontSize: 22, letterSpacing: 0.2 },
    });
  }, [navigation]);

  const resetDraft = () => {
    stopStatusTune();
    setDraft(null);
    setSong(null);
    setTagged([]);
    setText('');
  };

  // Preview attached tune while composing (WhatsApp-style).
  useEffect(() => {
    if (!song?.url || (!draft && !composer)) {
      stopStatusTune();
      return undefined;
    }
    let alive = true;
    (async () => {
      const sound = await playStatusTune(song.url, { loop: true });
      if (!alive && sound) await stopStatusTune();
    })();
    return () => {
      alive = false;
      stopStatusTune();
    };
  }, [song?.url, draft, composer]);

  const openMine = () => {
    if (!mine.length) {
      setComposer(true);
      return;
    }
    navigation.navigate('StatusViewer', {
      name: 'My status',
      avatar: user?.profilePicture,
      statuses: mine,
      mine: true,
    });
  };

  const publish = async ({ type, mediaUrl, duration, caption }) => {
    await createStatus({
      type,
      text: type === 'text' ? text.trim() : '',
      mediaUrl,
      background: bg,
      caption: caption || '',
      audioUrl: song?.url || '',
      duration: duration || 0,
      mentionIds: tagged.map((p) => p.id),
    });
    resetDraft();
    setComposer(false);
    await load();
  };

  const postText = async () => {
    if (!text.trim() || posting) return;
    setPosting(true);
    try {
      await publish({ type: 'text' });
    } catch (e) {
      Alert.alert('Status', e.message || 'Could not post your status.');
    } finally {
      setPosting(false);
    }
  };

  const pickSong = () => setShowSongs(true);

  const takeMedia = async (kind, fromCamera) => {
    try {
      const video = kind === 'video';
      if (fromCamera) {
        const cam = await ImagePicker.requestCameraPermissionsAsync();
        if (!cam.granted) {
          Alert.alert('Permission needed', 'Camera access is required.');
          return;
        }
        if (video) {
          const mic = await Audio.requestPermissionsAsync();
          if (!mic.granted) {
            Alert.alert('Permission needed', 'Microphone access is required for video status.');
            return;
          }
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission needed', 'Photo access is required.');
          return;
        }
      }
      if (fromCamera) {
        setComposer(false);
        setInAppCamera(true);
        return;
      }
      const opts = {
        mediaTypes: [video ? 'videos' : 'images'],
        quality: 0.45,
        videoMaxDuration: 30,
      };
      const result = await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled) return;
      const asset = result.assets[0];
      let seconds = 0;
      if (video) {
        seconds = asset.duration ? asset.duration / 1000 : await durationSeconds(asset.uri);
        if (seconds > 30.5) {
          // WhatsApp-style: open trimmer instead of rejecting long videos.
          setComposer(false);
          setTrimVideo({ uri: asset.uri, duration: seconds });
          return;
        }
      }
      setComposer(false);
      setDraft({
        uri: asset.uri,
        type: video ? 'video' : 'image',
        mime: asset.mimeType || (video ? 'video/mp4' : 'image/jpeg'),
        name: asset.fileName || `status-${Date.now()}.${video ? 'mp4' : 'jpg'}`,
        duration: Math.round(seconds),
      });
    } catch (e) {
      Alert.alert('Status', 'Could not open that photo or video.');
    }
  };

  const sendDraft = async () => {
    if (!draft || posting) return;
    setPosting(true);
    setUploadPct(0);
    try {
      const uploaded = await uploadMedia(
        { uri: draft.uri, type: draft.mime, name: draft.name },
        (ratio) => setUploadPct(Math.min(99, Math.round(ratio * 100)))
      );
      const url = uploaded.url || uploaded.mediaUrl;
      if (!url) throw new Error('Upload failed');
      await publish({
        type: draft.type,
        mediaUrl: url,
        duration: draft.duration,
        caption: text.trim(),
      });
    } catch (e) {
      Alert.alert('Status', e.message || 'Could not post your status.');
    } finally {
      setPosting(false);
    }
  };

  const confirmDelete = () => {
    if (!mine.length) return;
    Alert.alert('Delete status', 'Remove your status updates?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await Promise.all(mine.map((s) => deleteStatus(s.id)));
            await load();
          } catch (e) {
            Alert.alert('Status', 'Could not delete your status.');
          }
        },
      },
    ]);
  };

  const toggleTag = (person) => {
    setTagged((prev) => prev.some((p) => p.id === person.id)
      ? prev.filter((p) => p.id !== person.id)
      : [...prev, person]);
  };

  const recent = updates.filter((u) => u.unseen > 0);
  const viewed = updates.filter((u) => u.unseen === 0);
  const rows = [
    { key: 'mine', kind: 'mine' },
    { key: 'h-channels', kind: 'header', title: 'Channels', action: 'create-channel' },
    ...channels.map((c) => ({ key: `ch-${c.id}`, kind: 'channel', item: c })),
    ...(recent.length ? [{ key: 'h-recent', kind: 'header', title: 'Recent updates' }] : []),
    ...recent.map((u) => ({ key: u.user._id || u.user.id, kind: 'user', item: u })),
    ...(viewed.length ? [{ key: 'h-viewed', kind: 'header', title: 'Viewed updates' }] : []),
    ...viewed.map((u) => ({ key: `v-${u.user._id || u.user.id}`, kind: 'user', item: u })),
  ];

  const openChannel = async (channel) => {
    try {
      if (!channel.joined && !channel.isOwner) {
        await joinChannel(channel.id);
      }
    } catch (e) {}
    navigation.navigate('Channel', { channelId: channel.id });
  };

  const submitCreateChannel = async () => {
    const name = channelName.trim();
    if (!name || creatingChannel) return;
    setCreatingChannel(true);
    try {
      const res = await createChannel({
        name,
        purpose: channelPurpose.trim() || `Updates from ${name}`,
        description: channelPurpose.trim() || `Updates from ${name}`,
        category: channelCategory || 'Updates',
        isPublic: true,
      });
      setShowCreateChannel(false);
      setChannelName('');
      setChannelPurpose('');
      setChannelCategory('Updates');
      await load();
      const id = res?.channelId || res?.channel?.id || res?.channel?._id;
      if (id) navigation.navigate('Channel', { channelId: id });
      else Alert.alert('Channel', 'Your channel was created. Find it under Channels.');
    } catch (e) {
      Alert.alert('Channel', e.message || 'Could not create the channel.');
    } finally {
      setCreatingChannel(false);
    }
  };

  const renderItem = ({ item }) => {
    if (item.kind === 'header') {
      return (
        <View style={styles.sectionRow}>
          <Text style={[styles.section, { color: colors.sub, marginBottom: 0, flex: 1 }]}>{item.title}</Text>
          {item.action === 'create-channel' ? (
            <TouchableOpacity
              style={styles.createChannelBtn}
              onPress={() => setShowCreateChannel(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Icon name="add" size={16} color="#00A66B" />
              <Text style={styles.createChannelText}>Create</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      );
    }
    if (item.kind === 'channel') {
      const c = item.item;
      return (
        <TouchableOpacity style={styles.row} onPress={() => openChannel(c)}>
          <View style={[styles.ring, styles.ringChannel]}>
            {c.avatar ? (
              <Image source={{ uri: toAbsoluteUrl(c.avatar) }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.fallback]}>
                <Icon name="megaphone" size={22} color="#fff" />
              </View>
            )}
          </View>
          <View style={styles.meta}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{c.name}</Text>
              {(c.isOfficial || c.isVerified) && (
                <Icon name="checkmark-circle" size={16} color="#00A66B" style={{ marginLeft: 4 }} />
              )}
            </View>
            <Text style={styles.sub} numberOfLines={1}>
              {c.joined ? 'Following' : 'Follow'} · {Number(c.subscriberCount || 0).toLocaleString()} followers
            </Text>
          </View>
          <Icon name="chevron-forward" size={18} color="#8696a0" />
        </TouchableOpacity>
      );
    }
    if (item.kind === 'mine') {
      const photo = user?.profilePicture;
      return (
        <TouchableOpacity style={styles.row} onPress={openMine} onLongPress={confirmDelete}>
          <View style={[styles.ring, mine.length ? styles.ringMine : styles.ringEmpty]}>
            {photo ? (
              <Image source={{ uri: toAbsoluteUrl(photo) }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.fallback]}>
                <Text style={styles.initial}>{user?.fullName?.charAt(0) || 'Y'}</Text>
              </View>
            )}
            {!mine.length && (
              <View style={styles.plus}>
                <Icon name="add" size={14} color="#fff" />
              </View>
            )}
          </View>
          <View style={styles.meta}>
            <Text style={[styles.name, { color: colors.text }]}>My status</Text>
            <Text style={styles.sub}>
              {mine.length
                ? `${mine.length} update${mine.length > 1 ? 's' : ''} · tap to view · hold to delete`
                : 'Photo, video, text, song or tags — premium status'}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.addPill}
            onPress={() => { resetDraft(); setComposer(true); }}
          >
            <Icon name="add" size={18} color="#fff" />
          </TouchableOpacity>
        </TouchableOpacity>
      );
    }
    const person = item.item;
    const u = person.user;
    const unseen = person.unseen > 0;
    return (
      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('StatusViewer', {
          name: u.fullName,
          avatar: u.profilePicture,
          userId: u._id || u.id,
          statuses: person.statuses,
          mine: false,
          tagged: !!person.tagged,
        })}
      >
        <View style={[styles.ring, unseen ? styles.ringNew : styles.ringSeen]}>
          {u.profilePicture ? (
            <Image source={{ uri: toAbsoluteUrl(u.profilePicture) }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.fallback]}>
              <Text style={styles.initial}>{u.fullName?.charAt(0) || '?'}</Text>
            </View>
          )}
        </View>
        <View style={styles.meta}>
          <Text style={[styles.name, { color: colors.text }]}>{u.fullName}</Text>
          <Text style={styles.sub}>
            {person.tagged ? 'Tagged you' : `${person.statuses.length} update${person.statuses.length > 1 ? 's' : ''}`}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  const tagSheet = (
    <Modal visible={showTags} transparent animationType="slide" onRequestClose={() => setShowTags(false)}>
      <View style={styles.sheetBackdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowTags(false)} />
        <View style={[styles.sheet, { backgroundColor: colors.card || '#fff' }]}>
          <Text style={[styles.sheetTitle, { color: colors.text }]}>Tag people</Text>
          <FlatList
            data={contacts}
            keyExtractor={(p) => p.id}
            style={{ maxHeight: 320 }}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={styles.sub}>Chat with someone first, then you can tag them.</Text>}
            renderItem={({ item: person }) => {
              const on = tagged.some((p) => p.id === person.id);
              return (
                <TouchableOpacity style={styles.tagRow} onPress={() => toggleTag(person)}>
                  <Text style={[styles.name, { color: colors.text }]}>{person.name}</Text>
                  <Icon name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? '#00A66B' : '#999'} />
                </TouchableOpacity>
              );
            }}
          />
          <TouchableOpacity style={styles.sheetDone} onPress={() => setShowTags(false)}>
            <Text style={styles.sheetDoneText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color="#00A66B" />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: 90 }}
        />
      )}
      <TouchableOpacity style={styles.fabPen} onPress={() => { resetDraft(); setComposer(true); }}>
        <Icon name="pencil" size={20} color="#00A66B" />
      </TouchableOpacity>
      <InAppCamera
        visible={inAppCamera}
        onClose={() => setInAppCamera(false)}
        onCapture={(shot) => {
          setInAppCamera(false);
          const video = shot.type === 'video';
          const seconds = video ? Math.round((shot.duration || 30000) / 1000) : 0;
          setDraft({
            uri: shot.uri,
            type: video ? 'video' : 'image',
            mime: shot.mimeType,
            name: shot.fileName,
            duration: seconds,
          });
        }}
      />
      <TouchableOpacity style={styles.fab} onPress={() => setComposer(true)}>
        <Icon name="camera" size={24} color="#fff" />
      </TouchableOpacity>

      <Modal visible={composer} animationType="slide" onRequestClose={() => setComposer(false)}>
        <View style={[styles.composer, { backgroundColor: bg }]}>
          <View style={styles.composerTop}>
            <TouchableOpacity onPress={() => setComposer(false)}>
              <Icon name="close" size={28} color="#fff" />
            </TouchableOpacity>
          </View>
          <Text style={styles.optionTitle}>Add to your status</Text>
          <Text style={styles.optionHint}>Photo · Video (30s) · Text · Song · Tags — like WhatsApp</Text>
          <View style={styles.optionGrid}>
            {[
              ['camera', 'Camera', () => takeMedia('image', true)],
              ['image', 'Photo', () => takeMedia('image', false)],
              ['videocam', 'Video · 30s', () => takeMedia('video', true)],
              ['film', 'Gallery video', () => takeMedia('video', false)],
              ['musical-notes', song ? 'Song ✓' : 'Add song', pickSong],
              ['pricetag', tagged.length ? `${tagged.length} tagged` : 'Tag people', () => setShowTags(true)],
            ].map(([icon, label, onPress]) => (
              <TouchableOpacity key={label} style={styles.option} onPress={onPress}>
                <Icon name={icon} size={26} color="#fff" />
                <Text style={styles.optionLabel}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {!!song && (
            <View style={styles.songAttached}>
              <Icon name="musical-notes" size={16} color="#fff" />
              <Text style={styles.songAttachedText} numberOfLines={1}>{song.name}</Text>
              <TouchableOpacity onPress={() => setSong(null)}>
                <Icon name="close-circle" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          )}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.templateRow}>
            {TEMPLATES.map((t) => (
              <TouchableOpacity
                key={t.id}
                style={[styles.templateChip, bg === t.color && styles.templateChipOn]}
                onPress={() => { setBg(t.color); setFontSize(t.size); }}
              >
                <Text style={styles.templateChipText}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <TextInput
            style={[styles.composerInput, { fontSize }]}
            placeholder="Type a status"
            placeholderTextColor="rgba(255,255,255,0.7)"
            value={text}
            onChangeText={setText}
            multiline
            maxLength={700}
          />
          <View style={styles.swatches}>
            {COLORS.map((c) => (
              <TouchableOpacity key={c} style={[styles.swatch, { backgroundColor: c }, bg === c && styles.swatchOn]} onPress={() => setBg(c)} />
            ))}
          </View>
          <View style={styles.toolRow}>
            {FONT_SIZES.map((s) => (
              <TouchableOpacity
                key={s}
                style={[styles.toolChip, fontSize === s && styles.toolChipOn]}
                onPress={() => setFontSize(s)}
              >
                <Text style={styles.toolChipText}>{s === 24 ? 'S' : s === 28 ? 'M' : 'L'}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.toolChip} onPress={() => setShowTags(true)}>
              <Icon name="pricetag" size={16} color="#fff" />
              <Text style={styles.toolChipText}>{tagged.length ? `${tagged.length} tagged` : 'Tag'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.toolChip} onPress={pickSong}>
              <Icon name="musical-notes" size={16} color="#fff" />
              <Text style={styles.toolChipText}>{song ? song.name : 'Song'}</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.send} onPress={postText} disabled={posting}>
            {posting ? <ActivityIndicator color="#075E54" /> : <Icon name="send" size={22} color="#075E54" />}
          </TouchableOpacity>
        </View>
        {tagSheet}
      </Modal>

      <Modal visible={!!draft} animationType="slide" onRequestClose={() => setDraft(null)}>
        <View style={styles.preview}>
          {draft?.type === 'video' ? (
            <Video
              source={{ uri: draft.uri }}
              style={styles.previewMedia}
              resizeMode="contain"
              shouldPlay
              isLooping
              isMuted={!!song}
              onLoad={() => {}}
            />
          ) : (
            <Image source={{ uri: draft?.uri }} style={styles.previewMedia} resizeMode="contain" />
          )}
          <View style={styles.previewTop}>
            <TouchableOpacity onPress={() => setDraft(null)}>
              <Icon name="close" size={28} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.previewTitle}>Add to status</Text>
            <View style={{ width: 28 }} />
          </View>
          {/* WhatsApp-style add tools — these are Vymera features, not third-party ads. */}
          <View style={styles.addTools}>
            <TouchableOpacity style={styles.addTool} onPress={pickSong}>
              <Icon name="musical-notes" size={22} color={song ? '#00A66B' : '#fff'} />
              <Text style={styles.addToolText}>{song ? 'Song ✓' : 'Add music'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.addTool} onPress={() => setShowTags(true)}>
              <Icon name="pricetag" size={22} color={tagged.length ? '#00A66B' : '#fff'} />
              <Text style={styles.addToolText}>{tagged.length ? `${tagged.length} tagged` : 'Tag people'}</Text>
            </TouchableOpacity>
          </View>
          {!!song && <Text style={styles.songBanner}>{song.name}</Text>}
          {!!tagged.length && (
            <Text style={styles.songBanner}>Tagged {tagged.map((p) => p.name).join(', ')}</Text>
          )}
          <View style={styles.captionBar}>
            <TextInput
              style={styles.captionInput}
              placeholder="Add a caption"
              placeholderTextColor="#ccc"
              value={text}
              onChangeText={setText}
            />
            <TouchableOpacity style={styles.send} onPress={sendDraft} disabled={posting}>
              {posting ? (
                <Text style={{ color: '#075E54', fontWeight: '700' }}>{uploadPct ? `${uploadPct}%` : '…'}</Text>
              ) : (
                <Icon name="send" size={22} color="#075E54" />
              )}
            </TouchableOpacity>
          </View>
        </View>
        {tagSheet}
      </Modal>

      <Modal
        visible={showCreateChannel}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCreateChannel(false)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setShowCreateChannel(false)} />
          <View style={[styles.sheet, { backgroundColor: colors.card || '#fff' }]}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>Create a channel</Text>
            <Text style={styles.sub}>
              Share business news, entertainment or public updates. Followers see your posts and the follower count — not each other.
            </Text>
            <TextInput
              style={[styles.channelInput, { color: colors.text, borderColor: colors.border || '#ddd' }]}
              placeholder="Channel name"
              placeholderTextColor="#999"
              value={channelName}
              onChangeText={setChannelName}
              maxLength={60}
            />
            <TextInput
              style={[styles.channelInput, styles.channelPurpose, { color: colors.text, borderColor: colors.border || '#ddd' }]}
              placeholder="Purpose (what will you post?)"
              placeholderTextColor="#999"
              value={channelPurpose}
              onChangeText={setChannelPurpose}
              multiline
              maxLength={280}
            />
            <View style={styles.categoryRow}>
              {['Updates', 'Business', 'News', 'Entertainment'].map((cat) => (
                <TouchableOpacity
                  key={cat}
                  style={[styles.categoryChip, channelCategory === cat && styles.categoryChipOn]}
                  onPress={() => setChannelCategory(cat)}
                >
                  <Text style={[styles.categoryChipText, channelCategory === cat && styles.categoryChipTextOn]}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              style={[styles.sheetDone, (!channelName.trim() || creatingChannel) && { opacity: 0.5 }]}
              onPress={submitCreateChannel}
              disabled={!channelName.trim() || creatingChannel}
            >
              <Text style={styles.sheetDoneText}>{creatingChannel ? 'Creating…' : 'Create channel'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <StatusSongPicker
        visible={showSongs}
        onClose={() => setShowSongs(false)}
        onSelect={(picked) => setSong(picked)}
      />
      <StatusVideoTrim
        visible={!!trimVideo}
        uri={trimVideo?.uri}
        durationSec={trimVideo?.duration || 0}
        onCancel={() => setTrimVideo(null)}
        onDone={(clipped) => {
          setTrimVideo(null);
          setDraft({
            uri: clipped.uri,
            type: 'video',
            mime: clipped.mime || 'video/mp4',
            name: clipped.name || `status-${Date.now()}.mp4`,
            duration: clipped.duration || 30,
          });
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  section: { fontSize: 13, fontWeight: '700', marginTop: 16, marginBottom: 4, marginHorizontal: 16 },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 4,
    marginHorizontal: 16,
  },
  createChannelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  createChannelText: { color: '#00A66B', fontWeight: '700', fontSize: 13, marginLeft: 2 },
  channelInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 12,
    fontSize: 15,
  },
  channelPurpose: { minHeight: 80, textAlignVertical: 'top' },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  categoryChip: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    marginBottom: 4,
  },
  categoryChipOn: { backgroundColor: '#E7F8F0', borderColor: '#00A66B' },
  categoryChipText: { color: '#555', fontSize: 13 },
  categoryChipTextOn: { color: '#075E54', fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  ring: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  ringNew: { borderColor: '#00A66B' },
  ringSeen: { borderColor: '#c5c5c5' },
  ringMine: { borderColor: '#00A66B' },
  ringEmpty: { borderColor: '#c5c5c5' },
  ringChannel: { borderColor: '#075E54' },
  avatar: { width: 50, height: 50, borderRadius: 25 },
  fallback: { backgroundColor: '#00A66B', alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#fff', fontSize: 20, fontWeight: '700' },
  plus: { position: 'absolute', right: -2, bottom: -2, width: 20, height: 20, borderRadius: 10, backgroundColor: '#00A66B', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  meta: { marginLeft: 14, flex: 1 },
  name: { fontSize: 16, fontWeight: '600' },
  sub: { color: '#8696A0', marginTop: 2, fontSize: 13 },
  addPill: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: '#00A66B',
    alignItems: 'center', justifyContent: 'center',
  },
  fab: { position: 'absolute', right: 18, bottom: 18, width: 56, height: 56, borderRadius: 28, backgroundColor: '#00A66B', alignItems: 'center', justifyContent: 'center', elevation: 4 },
  fabPen: { position: 'absolute', right: 26, bottom: 86, width: 40, height: 40, borderRadius: 12, backgroundColor: '#E7F8EF', alignItems: 'center', justifyContent: 'center' },
  composer: { flex: 1, paddingTop: 48, paddingHorizontal: 16 },
  composerTop: { flexDirection: 'row', alignItems: 'center' },
  optionTitle: { color: '#fff', fontSize: 22, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  optionHint: { color: 'rgba(255,255,255,0.75)', marginBottom: 14, fontSize: 13 },
  optionGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  option: { width: '46%', margin: '2%', paddingVertical: 16, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.2)', alignItems: 'center' },
  optionLabel: { color: '#fff', marginTop: 6, fontWeight: '600' },
  songAttached: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.28)',
    borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 10,
  },
  songAttachedText: { color: '#fff', marginHorizontal: 8, flex: 1, fontWeight: '600' },
  templateRow: { paddingVertical: 8, paddingRight: 8 },
  templateChip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.25)', marginRight: 8,
  },
  templateChipOn: { backgroundColor: 'rgba(255,255,255,0.28)', borderWidth: 1, borderColor: '#fff' },
  templateChipText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  composerInput: { flex: 1, color: '#fff', fontSize: 28, textAlign: 'center', textAlignVertical: 'center', fontWeight: '700' },
  swatches: { flexDirection: 'row', justifyContent: 'center', marginBottom: 12 },
  swatch: { width: 28, height: 28, borderRadius: 14, marginHorizontal: 5 },
  swatchOn: { borderWidth: 2, borderColor: '#fff' },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  toolChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, marginRight: 8, marginBottom: 6 },
  toolChipOn: { backgroundColor: 'rgba(255,255,255,0.28)' },
  toolChipText: { color: '#fff', marginLeft: 6, maxWidth: 140, fontWeight: '700' },
  send: { alignSelf: 'flex-end', backgroundColor: '#fff', width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  preview: { flex: 1, backgroundColor: '#000' },
  previewMedia: { flex: 1, width: '100%' },
  previewTop: { position: 'absolute', top: 48, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  songBanner: { position: 'absolute', left: 16, right: 16, bottom: 92, color: '#fff', textAlign: 'center' },
  previewTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  addTools: {
    position: 'absolute',
    top: 100,
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  addTool: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginHorizontal: 6,
  },
  addToolText: { color: '#fff', marginLeft: 8, fontWeight: '600', fontSize: 14 },
  captionBar: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  captionInput: { flex: 1, color: '#fff', backgroundColor: '#222', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, marginRight: 10 },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  tagRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  sheetDone: { backgroundColor: '#00A66B', borderRadius: 22, alignItems: 'center', paddingVertical: 12, marginTop: 8 },
  sheetDoneText: { color: '#fff', fontWeight: '700' },
});

export default StatusScreen;
