import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Image,
  TextInput,
  Alert,
  ActivityIndicator,
  Modal,
  Share,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSelector } from 'react-redux';
import { useTheme } from '../../context/ThemeContext';
import { useSocket } from '../../context/SocketContext';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Location from 'expo-location';
import { toAbsoluteUrl } from '../../utils/media';
import { useKeyboardOverlap } from '../../utils/keyboardInset';
import { uploadMedia } from '../../services/mediaService';
import { ensureContactsPermission, loadDeviceContacts } from '../../utils/deviceContacts';
import { buildContactPayload } from '../../utils/contactCard';
import { setActiveChat } from '../../utils/activeChat';
import LinkifiedText from '../../components/LinkifiedText';
import ContactMessageCard from '../../components/ContactMessageCard';
import VideoBubble from '../../components/VideoBubble';
import {
  getChannel,
  getChannelPosts,
  joinChannel,
  leaveChannel,
  createChannelPost,
  updateChannel,
  getChannelSubscribers,
  getChannelInvite,
} from '../../services/channelService';

const splitBlocks = (text) => {
  const raw = String(text || '');
  if (!raw.includes('```')) return [{ type: 'text', text: raw }];
  const parts = [];
  const re = /```([\s\S]*?)```/g;
  let last = 0;
  let match;
  while ((match = re.exec(raw))) {
    if (match.index > last) parts.push({ type: 'text', text: raw.slice(last, match.index) });
    parts.push({ type: 'code', text: match[1].replace(/^\w+\n/, '').trim() });
    last = match.index + match[0].length;
  }
  if (last < raw.length) parts.push({ type: 'text', text: raw.slice(last) });
  return parts.filter((part) => String(part.text || '').trim());
};

/**
 * WhatsApp-style channel — composer / keyboard matches ChatScreen.
 */
const ChannelScreen = ({ route, navigation }) => {
  const { channelId } = route.params || {};
  const { colors, isDark } = useTheme();
  const socket = useSocket();
  const insets = useSafeAreaInsets();
  const { inset: keyboardOverlap, visible: keyboardOpen, onLayout: onKeyboardLayout } = useKeyboardOverlap();
  const { user } = useSelector((state) => state.auth);
  const myId = user?._id || user?.id;
  const [channel, setChannel] = useState(null);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [composer, setComposer] = useState('');
  const [posting, setPosting] = useState(false);
  const [editingInfo, setEditingInfo] = useState(false);
  const [purposeDraft, setPurposeDraft] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [subscriberPreview, setSubscriberPreview] = useState(null);
  const [showAttach, setShowAttach] = useState(false);
  const [showPoll, setShowPoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [showContactPick, setShowContactPick] = useState(false);
  const [phoneContacts, setPhoneContacts] = useState([]);
  const listRef = useRef(null);
  const shouldStickBottom = useRef(true);

  useEffect(() => {
    setActiveChat(channelId);
    try { socket?.socket?.emit('alerts-seen', { channelId }); } catch (e) {}
    try {
      const { NativeModules } = require('react-native');
      NativeModules.VymeraWake?.dismissMessageNotification?.(channelId);
    } catch (e) {}
    return () => setActiveChat(null);
  }, [channelId, socket?.socket]);

  const scrollToLatest = useCallback(() => {
    if (!shouldStickBottom.current) return;
    requestAnimationFrame(() => {
      try {
        listRef.current?.scrollToEnd?.({ animated: false });
      } catch (e) {}
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const [ch, ps] = await Promise.all([
        getChannel(channelId),
        getChannelPosts(channelId),
      ]);
      shouldStickBottom.current = true;
      setChannel(ch.channel);
      // WhatsApp channel flow: oldest at top → newest at bottom (near composer).
      const sorted = [...(ps.posts || [])].sort((a, b) => {
        const d = Number(a.publishedAt || 0) - Number(b.publishedAt || 0);
        if (d) return d;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
      setPosts(sorted);
      setPurposeDraft(ch.channel?.purpose || ch.channel?.description || '');
      setNameDraft(ch.channel?.name || '');
      if (ch.channel?.canManage || ch.channel?.isOwner) {
        try {
          const sub = await getChannelSubscribers(channelId);
          setSubscriberPreview(sub);
        } catch (e) {
          setSubscriberPreview(null);
        }
      } else {
        setSubscriberPreview(null);
      }
      setTimeout(scrollToLatest, 120);
    } catch (e) {
      Alert.alert('Channel', e.message || 'Could not open channel');
    } finally {
      setLoading(false);
    }
  }, [channelId, scrollToLatest]);

  useEffect(() => {
    load();
  }, [load]);

  const canPost = !!(
    channel?.canManage
    || channel?.isOwner
    || String(channel?.ownerId) === String(myId)
  );

  const toggleJoin = async () => {
    if (!channel) return;
    try {
      if (channel.joined) await leaveChannel(channelId);
      else await joinChannel(channelId);
      await load();
    } catch (e) {
      Alert.alert('Channel', e.message || 'Could not update follow');
    }
  };

  const appendPost = (post) => {
    if (!post) return;
    setPosts((prev) => {
      const without = (prev || []).filter((p) => p.id !== post.id);
      const next = [...without, post];
      return next.sort((a, b) => {
        const d = Number(a.publishedAt || 0) - Number(b.publishedAt || 0);
        if (d) return d;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    });
    shouldStickBottom.current = true;
    setTimeout(scrollToLatest, 80);
  };

  const publish = async (payload) => {
    if (posting) return;
    setPosting(true);
    try {
      const res = await createChannelPost(channelId, payload);
      setComposer('');
      if (res?.post) appendPost(res.post);
      else await load();
    } catch (e) {
      const msg = e?.response?.data?.message || e.message || 'Could not publish';
      Alert.alert('Post', msg);
    } finally {
      setPosting(false);
    }
  };

  const sendPost = async () => {
    const text = composer.trim();
    if (!text) return;
    await publish({ content: text, postType: 'text' });
  };

  const uploadAndPost = async ({ uri, messageType, mime, name, content, mediaMetadata }) => {
    setShowAttach(false);
    setPosting(true);
    try {
      const uploaded = await uploadMedia({
        uri,
        type: mime || 'application/octet-stream',
        name: name || `channel-${Date.now()}`,
      });
      const mediaUrl = uploaded.url || uploaded.mediaUrl;
      const res = await createChannelPost(channelId, {
        content: content || '',
        mediaUrl,
        postType: messageType || 'image',
        mediaMetadata: mediaMetadata || { fileName: name },
      });
      setComposer('');
      if (res?.post) appendPost(res.post);
      else await load();
    } catch (e) {
      Alert.alert('Post', e?.response?.data?.message || e.message || 'Could not upload attachment');
    } finally {
      setPosting(false);
    }
  };

  const pickGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.8,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    const isVid = asset.type === 'video';
    await uploadAndPost({
      uri: asset.uri,
      messageType: isVid ? 'video' : 'image',
      mime: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
      name: asset.fileName || `media-${Date.now()}`,
      content: composer.trim(),
    });
  };

  const pickCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera', 'Allow camera access to take a photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.8,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    const isVid = asset.type === 'video';
    await uploadAndPost({
      uri: asset.uri,
      messageType: isVid ? 'video' : 'image',
      mime: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
      name: asset.fileName || `camera-${Date.now()}.jpg`,
      content: composer.trim(),
    });
  };

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled) return;
    const file = result.assets[0];
    await uploadAndPost({
      uri: file.uri,
      messageType: 'document',
      mime: file.mimeType || 'application/octet-stream',
      name: file.name,
      content: composer.trim() || file.name,
      mediaMetadata: { fileName: file.name, size: file.size },
    });
  };

  const pickAudio = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'audio/*',
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const file = result.assets[0];
    await uploadAndPost({
      uri: file.uri,
      messageType: 'audio',
      mime: file.mimeType || 'audio/mpeg',
      name: file.name,
      content: composer.trim() || file.name,
      mediaMetadata: { fileName: file.name, size: file.size },
    });
  };

  const shareLocation = async () => {
    setShowAttach(false);
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Location', 'Allow location to share where you are.');
      return;
    }
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await publish({
        content: `${pos.coords.latitude},${pos.coords.longitude}`,
        postType: 'location',
        mediaMetadata: {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        },
      });
    } catch (e) {
      Alert.alert('Location', 'Could not read your location.');
    }
  };

  const shareContact = async () => {
    setShowAttach(false);
    const ok = await ensureContactsPermission();
    if (!ok) {
      Alert.alert('Contacts', 'Allow contacts to share a person.');
      return;
    }
    const list = await loadDeviceContacts();
    setPhoneContacts(list);
    setShowContactPick(true);
  };

  const sendPoll = async () => {
    const question = pollQuestion.trim();
    const options = pollOptions.map((s) => s.trim()).filter(Boolean);
    if (!question || options.length < 2) {
      Alert.alert('Poll', 'Add a question and at least two options.');
      return;
    }
    setShowPoll(false);
    await publish({
      content: JSON.stringify({ question, options, votes: {} }),
      postType: 'poll',
    });
    setPollQuestion('');
    setPollOptions(['', '']);
  };

  const pickLogo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (result.canceled) return;
    try {
      const asset = result.assets[0];
      const uploaded = await uploadMedia({
        uri: asset.uri,
        type: asset.mimeType || 'image/jpeg',
        name: asset.fileName || `channel-logo-${Date.now()}.jpg`,
      });
      await updateChannel(channelId, { avatar: uploaded.url || uploaded.mediaUrl });
      await load();
    } catch (e) {
      Alert.alert('Logo', e.message || 'Could not update logo');
    }
  };

  const saveInfo = async () => {
    try {
      await updateChannel(channelId, {
        name: nameDraft.trim() || channel.name,
        purpose: purposeDraft.trim(),
        description: purposeDraft.trim(),
      });
      setEditingInfo(false);
      await load();
    } catch (e) {
      Alert.alert('Channel', e.message || 'Could not save');
    }
  };

  const shareInvite = async () => {
    try {
      const inv = await getChannelInvite(channelId);
      const url = inv?.inviteUrl || channel?.inviteUrl;
      if (!url) throw new Error('No link');
      await Share.share({ message: `Follow ${channel.name} on Vymera: ${url}`, url });
    } catch (e) {
      Alert.alert('Share', e.message || 'Could not share invite link');
    }
  };

  if (loading || !channel) {
    return (
      <View style={[styles.center, { paddingTop: insets.top, backgroundColor: colors.chatBg }]}>
        <ActivityIndicator color="#00A66B" />
      </View>
    );
  }

  const followerLabel = `${Number(channel.subscriberCount || 0).toLocaleString()} followers`;
  const verified = !!(channel.isVerified || channel.isOfficial);

  const renderPost = ({ item }) => {
    let poll = null;
    if (item.postType === 'poll') {
      try {
        poll = typeof item.content === 'string' ? JSON.parse(item.content) : item.content;
      } catch (e) {}
    }
    const meta = item.mediaMetadata || {};
    const loc = item.postType === 'location'
      ? { lat: meta.latitude, lng: meta.longitude }
      : null;

    const bodyColor = { color: colors.text };
    const blocks = (!poll && loc?.lat == null && item.postType !== 'contact' && item.postType !== 'document' && item.postType !== 'audio')
      ? splitBlocks(item.content)
      : [];
    const stamp = Number(item.publishedAt || 0);
    const when = stamp ? new Date(stamp > 1e12 ? stamp : stamp * 1000) : null;
    const timeLabel = when
      ? when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : '';
    const fileName = meta.fileName || item.content || (item.postType === 'audio' ? 'Audio' : 'Document');

    return (
      <View style={[styles.post, { backgroundColor: isDark ? colors.incoming : '#FFFFFF' }]}>
        {!!item.mediaUrl && (item.postType === 'image' || item.postType === 'gif') && (
          <Image source={{ uri: toAbsoluteUrl(item.mediaUrl) }} style={styles.postImage} />
        )}
        {!!item.mediaUrl && item.postType === 'video' && (
          <VideoBubble
            uri={item.mediaUrl}
            onPress={() => Linking.openURL(toAbsoluteUrl(item.mediaUrl))}
            style={styles.postVideo}
            width={undefined}
            height={210}
          />
        )}
        {!!item.mediaUrl && (item.postType === 'document' || item.postType === 'audio') && (
          <TouchableOpacity onPress={() => Linking.openURL(toAbsoluteUrl(item.mediaUrl))} style={styles.docRow}>
            <View style={[styles.docIcon, { backgroundColor: item.postType === 'audio' ? '#FF6D00' : '#1E88E5' }]}>
              <Icon name={item.postType === 'audio' ? 'musical-notes' : 'document-text'} size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.docName, bodyColor]} numberOfLines={2}>{fileName}</Text>
              <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>
                {item.postType === 'audio' ? 'Audio' : 'Document'} · Tap to open
              </Text>
            </View>
          </TouchableOpacity>
        )}
        {poll ? (
          <View style={styles.postPad}>
            <Text style={[styles.postBody, bodyColor, { fontWeight: '700' }]}>{poll.question}</Text>
            {(poll.options || []).map((opt, i) => (
              <View key={`${item.id}-o-${i}`} style={[styles.pollOption, { borderColor: isDark ? '#2A3942' : '#D1D7DB' }]}>
                <View style={[styles.pollDot, { borderColor: '#00A66B' }]} />
                <Text style={[styles.pollOptionText, bodyColor]}>{opt}</Text>
              </View>
            ))}
          </View>
        ) : loc?.lat != null ? (
          <TouchableOpacity
            onPress={() => Linking.openURL(`https://maps.google.com/?q=${loc.lat},${loc.lng}`)}
            style={styles.docRow}
          >
            <View style={[styles.docIcon, { backgroundColor: '#1FA855' }]}>
              <Icon name="location" size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.docName, bodyColor]}>Location</Text>
              <Text style={{ color: '#027EB5', fontSize: 12, marginTop: 2 }}>Open in Maps</Text>
            </View>
          </TouchableOpacity>
        ) : item.postType === 'contact' ? (
          <View style={styles.postPad}>
            <ContactMessageCard content={item.content} textColor={colors.text} />
          </View>
        ) : (
          <View style={styles.postPad}>
            {blocks.map((block, i) => (
              block.type === 'code' ? (
                <View key={`${item.id}-c-${i}`} style={[styles.codeBlock, { backgroundColor: isDark ? '#0B141A' : '#F4F6F8', borderColor: colors.border }]}>
                  <Text style={[styles.codeLabel, { color: colors.sub }]}>CODE</Text>
                  <Text style={[styles.codeText, { color: colors.text }]}>{block.text}</Text>
                </View>
              ) : (
                <LinkifiedText key={`${item.id}-t-${i}`} text={block.text.trim()} style={[styles.postBody, bodyColor]} />
              )
            ))}
          </View>
        )}
        {!!timeLabel && (
          <Text style={[styles.postTime, { color: colors.sub }]}>{timeLabel}</Text>
        )}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={undefined}
      onLayout={onKeyboardLayout}
      style={[styles.screen, { backgroundColor: colors.chatBg }, keyboardOverlap > 0 && { paddingBottom: keyboardOverlap }]}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.header, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
          <Icon name="arrow-back" size={24} color={colors.headerText} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: colors.headerText }]} numberOfLines={1}>{channel.name}</Text>
            {verified ? (
              <Icon name="checkmark-circle" size={18} color="#1DA1F2" style={{ marginLeft: 4 }} />
            ) : null}
          </View>
          <Text style={[styles.sub, { color: isDark ? '#AEBAC1' : 'rgba(255,255,255,0.85)' }]}>{followerLabel}</Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} onPress={shareInvite}>
          <Icon name="share-social-outline" size={22} color={colors.headerText} />
        </TouchableOpacity>
        {!canPost && (
          <TouchableOpacity style={[styles.followBtn, channel.joined && styles.followingBtn]} onPress={toggleJoin}>
            <Text style={[styles.followText, channel.joined && styles.followingText]}>
              {channel.joined ? 'Following' : 'Follow'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        ref={listRef}
        data={posts}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingBottom: 16 }}
        onContentSizeChange={scrollToLatest}
        onScrollBeginDrag={() => { shouldStickBottom.current = false; }}
        ListHeaderComponent={(
          <View style={[styles.infoCard, { backgroundColor: colors.card }]}>
            <TouchableOpacity disabled={!canPost} onPress={canPost ? pickLogo : undefined}>
              {channel.avatar ? (
                <Image source={{ uri: toAbsoluteUrl(channel.avatar) }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarLetter}>{(channel.name || 'V').charAt(0)}</Text>
                </View>
              )}
              {canPost && (
                <View style={styles.logoBadge}>
                  <Icon name="camera" size={14} color="#fff" />
                </View>
              )}
            </TouchableOpacity>
            <View style={styles.titleRow}>
              <Text style={[styles.infoName, { color: colors.text }]}>{channel.name}</Text>
              {verified ? (
                <Icon name="checkmark-circle" size={20} color="#1DA1F2" style={{ marginLeft: 6 }} />
              ) : null}
            </View>
            {!!channel.username && <Text style={styles.handle}>@{channel.username}</Text>}
            <Text style={[styles.followers, { color: colors.text }]}>{followerLabel}</Text>
            {!!channel.inviteUrl && (
              <Text style={styles.inviteHint} numberOfLines={1}>{channel.inviteUrl}</Text>
            )}
            <Text style={[styles.purposeLabel, { color: colors.text }]}>About this channel</Text>
            {editingInfo ? (
              <>
                <TextInput
                  style={[styles.purposeInput, { backgroundColor: colors.input, color: colors.text, borderColor: colors.border }]}
                  value={nameDraft}
                  onChangeText={setNameDraft}
                  placeholder="Channel name"
                  placeholderTextColor={colors.sub}
                />
                <TextInput
                  style={[styles.purposeInput, { minHeight: 90, backgroundColor: colors.input, color: colors.text, borderColor: colors.border }]}
                  value={purposeDraft}
                  onChangeText={setPurposeDraft}
                  multiline
                  placeholder="What is this channel for?"
                  placeholderTextColor={colors.sub}
                />
                <TouchableOpacity style={styles.saveBtn} onPress={saveInfo}>
                  <Text style={styles.saveBtnText}>Save</Text>
                </TouchableOpacity>
              </>
            ) : (
              <Text style={[styles.purpose, { color: colors.sub }]}>
                {channel.purpose || channel.description || 'Updates from this channel.'}
              </Text>
            )}
            <Text style={styles.privacyNote}>
              Followers cannot see each other. Only channel admins can post.
            </Text>
            {canPost && (
              <View style={styles.adminActions}>
                <TouchableOpacity onPress={() => setEditingInfo((v) => !v)}>
                  <Text style={styles.editLink}>{editingInfo ? 'Cancel' : 'Edit info'}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={pickLogo}>
                  <Text style={styles.editLink}>Change logo</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={shareInvite}>
                  <Text style={styles.editLink}>Share link</Text>
                </TouchableOpacity>
              </View>
            )}
            {canPost && subscriberPreview && !subscriberPreview.hidden && (
              <Text style={styles.adminNote}>
                Admin view: {(subscriberPreview.subscribers || []).length} listed · {followerLabel}
              </Text>
            )}
          </View>
        )}
        ListEmptyComponent={(
          <Text style={[styles.empty, { color: colors.sub }]}>
            {canPost ? 'No updates yet. Post your first update below.' : 'No updates yet. Follow to get posts from this channel.'}
          </Text>
        )}
        renderItem={renderPost}
      />

      {canPost && (
        <View style={[styles.inputContainer, { paddingBottom: 8, backgroundColor: colors.inputBar }]}>
          <TouchableOpacity style={styles.attachButton} onPress={() => setShowAttach(true)}>
            <Icon name="attach" size={24} color={colors.sub} />
          </TouchableOpacity>
          <TextInput
            style={[styles.input, { backgroundColor: colors.input, color: colors.text }]}
            value={composer}
            onChangeText={setComposer}
            placeholder="Type a message..."
            placeholderTextColor="#8696A0"
            multiline
            blurOnSubmit={false}
          />
          <TouchableOpacity
            style={[styles.sendButton, (!composer.trim() || posting) && styles.sendDisabled]}
            onPress={sendPost}
            disabled={!composer.trim() || posting}
          >
            {posting
              ? <ActivityIndicator color="#fff" size="small" />
              : <Icon name="send" size={22} color="#fff" />}
          </TouchableOpacity>
        </View>
      )}
      {!keyboardOpen && (
        <View style={{ height: insets.bottom, backgroundColor: colors.inputBar }} />
      )}

      <Modal visible={showAttach} transparent animationType="slide" onRequestClose={() => setShowAttach(false)}>
        <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={() => setShowAttach(false)}>
          <View style={[styles.attachSheet, { backgroundColor: colors.card }]} onStartShouldSetResponder={() => true}>
            <View style={[styles.attachHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.attachTitle, { color: colors.text }]}>Share</Text>
            <View style={styles.attachGrid}>
              {[
                { label: 'Gallery', icon: 'images', color: '#7C4DFF', onPress: pickGallery },
                { label: 'Camera', icon: 'camera', color: '#E91E63', onPress: pickCamera },
                { label: 'Document', icon: 'document', color: '#1E88E5', onPress: pickDocument },
                { label: 'Audio', icon: 'musical-notes', color: '#FF6D00', onPress: pickAudio },
                { label: 'Location', icon: 'location', color: '#1FA855', onPress: shareLocation },
                { label: 'Contact', icon: 'person', color: '#039BE5', onPress: shareContact },
                {
                  label: 'Poll',
                  icon: 'stats-chart',
                  color: '#00A66B',
                  onPress: () => { setShowAttach(false); setShowPoll(true); },
                },
              ].map((item) => (
                <TouchableOpacity key={item.label} style={styles.attachOption} onPress={item.onPress}>
                  <View style={[styles.attachIcon, { backgroundColor: item.color }]}>
                    <Icon name={item.icon} size={22} color="#fff" />
                  </View>
                  <Text style={[styles.attachLabel, { color: colors.text }]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showContactPick} transparent animationType="slide" onRequestClose={() => setShowContactPick(false)}>
        <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={() => setShowContactPick(false)}>
          <View style={[styles.attachSheet, { backgroundColor: colors.card }]} onStartShouldSetResponder={() => true}>
            <Text style={[styles.attachTitle, { color: colors.text }]}>Share a contact</Text>
            <FlatList
              data={phoneContacts}
              keyExtractor={(c) => c.digits || c.number || c.name}
              style={{ maxHeight: 320 }}
              renderItem={({ item: person }) => (
                <TouchableOpacity
                  style={{ paddingVertical: 12 }}
                  onPress={() => {
                    setShowContactPick(false);
                    publish({
                      content: JSON.stringify(buildContactPayload(person)),
                      postType: 'contact',
                    });
                  }}
                >
                  <Text style={{ fontWeight: '600', color: colors.text }}>{person.name}</Text>
                  <Text style={{ color: colors.sub, fontSize: 12 }}>{person.number}</Text>
                </TouchableOpacity>
              )}
              ListEmptyComponent={<Text style={{ color: '#8696a0' }}>No contacts found</Text>}
            />
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showPoll} transparent animationType="slide" onRequestClose={() => setShowPoll(false)}>
        <View style={styles.sheetBackdrop}>
          <View style={[styles.attachSheet, { backgroundColor: colors.card }]}>
            <Text style={[styles.attachTitle, { color: colors.text }]}>Create poll</Text>
            <TextInput
              style={[styles.purposeInput, { backgroundColor: colors.input, color: colors.text, borderColor: colors.border }]}
              placeholder="Question"
              placeholderTextColor={colors.sub}
              value={pollQuestion}
              onChangeText={setPollQuestion}
            />
            {pollOptions.map((opt, i) => (
              <TextInput
                key={`opt-${i}`}
                style={[styles.purposeInput, { backgroundColor: colors.input, color: colors.text, borderColor: colors.border }]}
                placeholder={`Option ${i + 1}`}
                placeholderTextColor={colors.sub}
                value={opt}
                onChangeText={(t) => {
                  const next = [...pollOptions];
                  next[i] = t;
                  setPollOptions(next);
                }}
              />
            ))}
            {pollOptions.length < 4 && (
              <TouchableOpacity onPress={() => setPollOptions((o) => [...o, ''])}>
                <Text style={styles.editLink}>Add option</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.saveBtn} onPress={sendPoll}>
              <Text style={styles.saveBtnText}>Post poll</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowPoll(false)}>
              <Text style={[styles.editLink, { textAlign: 'center', marginTop: 12 }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F0F2F5' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 10,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e6e6e6',
  },
  iconBtn: { padding: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '700', color: '#111', maxWidth: 160 },
  sub: { fontSize: 12, color: '#667781' },
  followBtn: {
    backgroundColor: '#00A66B',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  followingBtn: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#00A66B' },
  followText: { color: '#fff', fontWeight: '700' },
  followingText: { color: '#00A66B' },
  infoCard: {
    margin: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
    alignItems: 'center',
  },
  avatar: { width: 84, height: 84, borderRadius: 42 },
  avatarFallback: { backgroundColor: '#00A66B', alignItems: 'center', justifyContent: 'center' },
  avatarLetter: { color: '#fff', fontSize: 34, fontWeight: '800' },
  logoBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#075E54',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  infoName: { marginTop: 10, fontSize: 22, fontWeight: '800', color: '#111' },
  handle: { color: '#667781', marginTop: 2 },
  followers: { marginTop: 8, color: '#111', fontWeight: '600' },
  inviteHint: { marginTop: 4, fontSize: 11, color: '#8696a0', maxWidth: '100%' },
  purposeLabel: { alignSelf: 'stretch', marginTop: 16, fontWeight: '700', color: '#111' },
  purpose: { alignSelf: 'stretch', marginTop: 6, color: '#3b4a54', lineHeight: 21 },
  purposeInput: {
    alignSelf: 'stretch',
    marginTop: 8,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#d1d7db',
    borderRadius: 10,
    padding: 10,
    textAlignVertical: 'top',
    backgroundColor: '#fff',
  },
  saveBtn: {
    marginTop: 10,
    backgroundColor: '#00A66B',
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 8,
    alignSelf: 'center',
  },
  saveBtnText: { color: '#fff', fontWeight: '700' },
  privacyNote: { marginTop: 12, fontSize: 12, color: '#8696a0', textAlign: 'center' },
  adminActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 8 },
  editLink: { marginTop: 8, marginHorizontal: 8, color: '#00A66B', fontWeight: '700' },
  adminNote: { marginTop: 8, fontSize: 12, color: '#667781' },
  empty: { textAlign: 'center', color: '#8696a0', marginTop: 24, paddingHorizontal: 24 },
  post: {
    alignSelf: 'flex-start',
    maxWidth: '92%',
    marginLeft: 10,
    marginRight: 28,
    marginBottom: 8,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderTopLeftRadius: 4,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 1.5,
    elevation: 1,
  },
  postPad: { paddingHorizontal: 10, paddingTop: 8 },
  docRow: { flexDirection: 'row', alignItems: 'center', padding: 10 },
  docIcon: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  docName: { fontSize: 15, fontWeight: '700' },
  pollDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    marginRight: 8,
  },
  codeLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6, marginBottom: 4 },
  codeBlock: {
    marginTop: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
  },
  codeText: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 13,
    lineHeight: 18,
  },
  postHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  postChannel: { fontWeight: '700', color: '#075E54' },
  postTime: { fontSize: 11, alignSelf: 'flex-end', marginRight: 8, marginBottom: 6, marginTop: 2 },
  postBody: { color: '#111', fontSize: 15, lineHeight: 22 },
  postImage: { width: '100%', height: 220, backgroundColor: '#111' },
  postVideo: { width: '100%', height: 210, backgroundColor: '#111' },
  fileChip: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E7F8F0',
    borderRadius: 10,
    padding: 10,
  },
  fileChipText: { marginLeft: 8, color: '#075E54', fontWeight: '600', flex: 1 },
  pollOption: {
    marginTop: 6,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pollOptionText: { color: '#111' },
  // Match ChatScreen input bar
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 6,
    paddingTop: 6,
    backgroundColor: '#F0F2F5',
  },
  attachButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 42,
    backgroundColor: '#fff',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    marginHorizontal: 4,
    fontSize: 16,
    color: '#111',
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#00A66B',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  sendDisabled: { opacity: 0.45 },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  attachSheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 16,
    paddingBottom: 28,
  },
  attachHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#ccc',
    marginBottom: 12,
  },
  attachTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12, color: '#111' },
  attachGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  attachOption: { width: '33.33%', alignItems: 'center', marginBottom: 16 },
  attachIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachLabel: { marginTop: 6, fontSize: 12, color: '#333' },
});

export default ChannelScreen;
