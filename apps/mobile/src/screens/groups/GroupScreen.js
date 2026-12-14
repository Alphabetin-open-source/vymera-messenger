import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  KeyboardAvoidingView,
  Alert,
  Pressable,
  Modal,
  Image,
  Linking,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { getGroupMessagesAsync, sendGroupMessageAsync } from '../../redux/slices/groupSlice';
import { initiateGroupCall } from '../../services/callService';
import { useSocket } from '../../context/SocketContext';
import Icon from 'react-native-vector-icons/Ionicons';
import { formatTimeIST } from '../../utils/format';
import { useKeyboardOverlap } from '../../utils/keyboardInset';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setActiveChat } from '../../utils/activeChat';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Location from 'expo-location';
import { uploadMedia } from '../../services/mediaService';
import { ensureContactsPermission, loadDeviceContacts } from '../../utils/deviceContacts';
import { buildContactPayload } from '../../utils/contactCard';
import { toAbsoluteUrl } from '../../utils/media';
import { useTheme } from '../../context/ThemeContext';
import { openMessage, isEnvelope } from '../../utils/e2ee';
import { previewTextOf } from '../../utils/messagePreview';
import LinkifiedText from '../../components/LinkifiedText';
import ContactMessageCard from '../../components/ContactMessageCard';
import VideoBubble from '../../components/VideoBubble';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { restoreLocal } from '../../redux/slices/groupSlice';


const GroupScreen = ({ route, navigation }) => {
  const { groupId } = route.params;

  const { colors } = useTheme();
  const { inset: keyboardOverlap, visible: keyboardOpen, onLayout: onKeyboardLayout } = useKeyboardOverlap();
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const { messages, groups } = useSelector((state) => state.group);
  const { user } = useSelector((state) => state.auth);
  const socket = useSocket();
  const [ongoingCall, setOngoingCall] = useState(null);

  const group = groups.find((g) => (g._id || g.id) === groupId);

  const startGroupCall = async (callType) => {
    try {
      const res = await initiateGroupCall({ groupId, callType });
      if (!res?.success) throw new Error(res?.message || 'Failed');
      navigation.navigate('GroupCall', {
        callId: res.call._id,
        groupId,
        groupName: group?.name,
        callType,
        endsAt: res.endsAt,
        joinLink: res.joinLink,
      });
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.message || e.message || 'Could not start group call');
    }
  };

  const onCallPress = () => {
    Alert.alert('Group call', 'Start a group call? (free calls last up to 30 minutes)', [
      { text: 'Voice call', onPress: () => startGroupCall('audio') },
      { text: 'Video call', onPress: () => startGroupCall('video') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  React.useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={onCallPress}>
            <Icon name="call-outline" size={24} color="#fff" style={{ marginRight: 18 }} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('GroupSettings', { groupId })}>
            <Icon name="settings-outline" size={24} color="#fff" style={{ marginRight: 16 }} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, groupId, group?.name]);
  const [message, setMessage] = useState('');
  const [showAttach, setShowAttach] = useState(false);
  const [showContactPick, setShowContactPick] = useState(false);
  const [phoneContacts, setPhoneContacts] = useState([]);
  const [showLocOptions, setShowLocOptions] = useState(false);
  const [showPoll, setShowPoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const flatListRef = useRef(null);

  // Cache group history on-device (same pattern as 1:1 chats).
  const groupMessages = messages[groupId];
  useEffect(() => {
    if (!groupMessages?.length) return;
    const slim = groupMessages.slice(-80).map((m) => ({
      _id: m._id,
      groupId: m.groupId || groupId,
      content: m.content,
      messageType: m.messageType,
      mediaUrl: m.mediaUrl,
      mediaMetadata: m.mediaMetadata,
      duration: m.duration,
      sender: m.sender,
      senderId: m.senderId,
      createdAt: m.createdAt,
    }));
    AsyncStorage.setItem(`@cache_group_${groupId}`, JSON.stringify(slim)).catch(() => {});
  }, [groupMessages, groupId]);

  useEffect(() => {
    AsyncStorage.getItem(`@cache_group_${groupId}`)
      .then((raw) => {
        if (!raw) return;
        const cached = JSON.parse(raw);
        if (Array.isArray(cached) && cached.length) {
          dispatch(restoreLocal({ messages: { [groupId]: cached } }));
        }
      })
      .catch(() => {})
      .finally(() => dispatch(getGroupMessagesAsync({ groupId, page: 1 })));
    socket?.joinGroup(groupId);
    setActiveChat(groupId);
    try { socket?.socket?.emit('alerts-seen', { groupId }); } catch (e) {}
    try {
      const { NativeModules } = require('react-native');
      NativeModules.VymeraWake?.dismissMessageNotification?.(groupId);
    } catch (e) {}

    const onGroupMessage = async (data) => {
      if (data.groupId !== groupId || !data.message) return;
      const my = user?._id || user?.id;
      const message = await openMessage(data.message, my);
      dispatch({ type: 'group/addGroupMessage', payload: { groupId, message } });
    };
    socket?.socket?.on('new-group-message', onGroupMessage);

    // Ongoing-call banner: show a WhatsApp-style "Join" pill while a
    // group call is live, hide it when it ends.
    const onCallStarted = (data) => {
      if (data.groupId === groupId) setOngoingCall(data);
    };
    const onCallEnded = (data) => {
      if (data.groupId === groupId || data.callId === ongoingCall?.callId) {
        setOngoingCall(null);
      }
    };
    socket?.socket?.on('group-call-started', onCallStarted);
    socket?.socket?.on('group-call-ended', onCallEnded);

    return () => {
      setActiveChat(null);
      // Remove ONLY this screen's handler (see ChatScreen).
      socket?.socket?.off('new-group-message', onGroupMessage);
      socket?.socket?.off('group-call-started', onCallStarted);
      socket?.socket?.off('group-call-ended', onCallEnded);
    };
  }, [groupId, dispatch, socket]);

  const handleSendMessage = async () => {
    if (!message.trim()) return;
    const text = message;
    setMessage('');
    await dispatch(sendGroupMessageAsync({ groupId, content: text, messageType: 'text' }));
  };

  const sendGroupMedia = async ({ uri, messageType, mime, name, mediaMetadata, content }) => {
    try {
      let mediaUrl;
      if (uri) {
        const uploaded = await uploadMedia({ uri, type: mime, name });
        mediaUrl = uploaded.url || uploaded.mediaUrl;
        if (!mediaUrl) throw new Error('Upload returned no URL');
      }
      const result = await dispatch(sendGroupMessageAsync({
        groupId,
        content: content || name || '',
        messageType,
        mediaUrl,
        mediaMetadata: mediaMetadata || (name ? { fileName: name } : null),
      }));
      if (result.type?.endsWith('/rejected')) {
        Alert.alert('Send', result.payload || 'Could not send that attachment.');
      }
    } catch (e) {
      Alert.alert('Send', e.message || 'Could not send that attachment.');
    }
  };

  const handlePickMedia = async () => {
    setShowAttach(false);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.7,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    const isVid = asset.type === 'video';
    await sendGroupMedia({
      uri: asset.uri,
      messageType: isVid ? 'video' : 'image',
      mime: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
      name: asset.fileName || `media-${Date.now()}`,
      mediaMetadata: { fileName: asset.fileName },
    });
  };

  const handleCamera = async () => {
    setShowAttach(false);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera', 'Allow camera access to take a photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.7,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    const isVid = asset.type === 'video';
    await sendGroupMedia({
      uri: asset.uri,
      messageType: isVid ? 'video' : 'image',
      mime: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
      name: asset.fileName || `camera-${Date.now()}.jpg`,
    });
  };

  const handlePickAudio = async () => {
    setShowAttach(false);
    const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
    if (result.canceled) return;
    const file = result.assets[0];
    await sendGroupMedia({
      uri: file.uri,
      messageType: 'audio',
      mime: file.mimeType || 'audio/mpeg',
      name: file.name,
      mediaMetadata: { fileName: file.name, size: file.size },
    });
  };

  const handlePickDocument = async () => {
    setShowAttach(false);
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled) return;
    const file = result.assets[0];
    await sendGroupMedia({
      uri: file.uri,
      messageType: 'document',
      mime: file.mimeType || 'application/octet-stream',
      name: file.name,
      mediaMetadata: { fileName: file.name, size: file.size },
    });
  };

  const handleShareContact = async () => {
    setShowAttach(false);
    const ok = await ensureContactsPermission();
    if (!ok) {
      Alert.alert('Contacts', 'Allow contacts to share a person.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Settings', onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    const list = await loadDeviceContacts();
    setPhoneContacts(list);
    setShowContactPick(true);
  };

  const sendCurrentLocation = async () => {
    setShowLocOptions(false);
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Location', 'Allow location to share where you are.');
      return;
    }
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const result = await dispatch(sendGroupMessageAsync({
        groupId,
        content: `${pos.coords.latitude},${pos.coords.longitude}`,
        messageType: 'location',
        mediaMetadata: { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
      }));
      if (result.type?.endsWith('/rejected')) {
        Alert.alert('Location', result.payload || 'Could not send location.');
      }
    } catch (e) {
      Alert.alert('Location', 'Could not read your location.');
    }
  };

  const sendPoll = async () => {
    const question = pollQuestion.trim();
    const options = pollOptions.map((s) => s.trim()).filter(Boolean);
    if (!question || options.length < 2) {
      Alert.alert('Poll', 'Add a question and at least two options.');
      return;
    }
    setShowPoll(false);
    const result = await dispatch(sendGroupMessageAsync({
      groupId,
      content: JSON.stringify({ question, options, votes: {} }),
      messageType: 'poll',
    }));
    if (result.type?.endsWith('/rejected')) {
      Alert.alert('Poll', result.payload || 'Could not send poll.');
    }
    setPollQuestion('');
    setPollOptions(['', '']);
  };

  const renderMessage = ({ item }) => {
    const isOwn = item.sender?._id === user?._id || item.senderId === user?._id;
    const sender = item.sender;
    const textColor = colors.text;
    const meta = typeof item.mediaMetadata === 'string'
      ? (() => { try { return JSON.parse(item.mediaMetadata); } catch (e) { return {}; } })()
      : (item.mediaMetadata || {});
    let poll = null;
    if (item.messageType === 'poll') {
      try {
        poll = typeof item.content === 'string' ? JSON.parse(item.content) : item.content;
      } catch (e) {}
    }
    const lat = meta.latitude ?? (String(item.content || '').split(',')[0]);
    const lng = meta.longitude ?? (String(item.content || '').split(',')[1]);

    return (
      <View style={[styles.messageContainer, isOwn ? styles.ownMessage : styles.otherMessage]}>
        <View style={[styles.messageBubble, isOwn ? styles.ownBubble : styles.otherBubble, { backgroundColor: isOwn ? colors.outgoing : colors.incoming }]}>
          {!isOwn && (
            <TouchableOpacity
              onPress={() =>
                navigation.navigate('ContactProfile', {
                  peerId: sender?._id || sender?.id || item.senderId,
                  peerName: sender?.fullName,
                  peerAvatar: sender?.profilePicture,
                  peerUsername: sender?.username,
                  peerAbout: sender?.bio,
                })
              }
            >
              <Text style={styles.senderName}>{sender?.fullName || 'User'}</Text>
            </TouchableOpacity>
          )}
          {item.messageType === 'image' && item.mediaUrl ? (
            <Image source={{ uri: toAbsoluteUrl(item.mediaUrl) }} style={styles.preview} />
          ) : item.messageType === 'video' && item.mediaUrl ? (
            <VideoBubble
              uri={item.mediaUrl}
              onPress={() => Linking.openURL(toAbsoluteUrl(item.mediaUrl))}
              width={210}
              height={150}
            />
          ) : item.messageType === 'audio' && item.mediaUrl ? (
            <TouchableOpacity onPress={() => Linking.openURL(toAbsoluteUrl(item.mediaUrl))}>
              <Text style={[styles.messageText, { color: textColor }]}>
                🎤 {meta.fileName || 'Voice message'}{item.duration ? ` · ${item.duration}s` : ''}
              </Text>
            </TouchableOpacity>
          ) : item.messageType === 'location' ? (
            <TouchableOpacity
              onPress={() => {
                if (lat && lng) Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`);
              }}
            >
              <Text style={[styles.messageText, { color: textColor, fontWeight: '700' }]}>📍 Location</Text>
              <Text style={[styles.messageText, { color: '#027EB5', fontSize: 12 }]}>Tap to open in Maps</Text>
            </TouchableOpacity>
          ) : item.messageType === 'document' ? (
            <TouchableOpacity
              onPress={() => {
                if (item.mediaUrl) Linking.openURL(toAbsoluteUrl(item.mediaUrl));
                else Alert.alert('Document', 'File is not available yet.');
              }}
            >
              <View style={styles.fileChip}>
                <Icon name="document-text" size={20} color="#075E54" />
                <Text style={styles.fileChipText} numberOfLines={2}>
                  {meta.fileName || item.content || 'Document'}
                </Text>
              </View>
            </TouchableOpacity>
          ) : item.messageType === 'contact' ? (
            <ContactMessageCard content={item.content} textColor={textColor} />
          ) : poll ? (
            <View>
              <Text style={[styles.messageText, { color: textColor, fontWeight: '700' }]}>{poll.question}</Text>
              {(poll.options || []).map((opt, i) => (
                <View key={`${item._id}-p-${i}`} style={styles.pollOption}>
                  <Text style={{ color: textColor }}>{opt}</Text>
                </View>
              ))}
            </View>
          ) : (
            <LinkifiedText
              text={isEnvelope(item.content) ? previewTextOf(item) : (item.content || '')}
              style={[styles.messageText, { color: textColor }]}
            />
          )}
          <Text style={styles.messageTime}>
            {formatTimeIST(item.createdAt)}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={undefined}
      onLayout={onKeyboardLayout}
      style={[styles.container, { backgroundColor: colors.chatBg }, keyboardOverlap > 0 && { paddingBottom: keyboardOverlap }]}
    >
      <FlatList
        ref={flatListRef}
        // Inverted keeps history pinned at the bottom (no jumping)
        data={[...(messages[groupId] || [])].reverse()}
        renderItem={renderMessage}
        inverted
        keyExtractor={(item) => item._id}
        contentContainerStyle={styles.messagesList}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        initialNumToRender={15}
        maxToRenderPerBatch={10}
        windowSize={10}
        updateCellsBatchingPeriod={50}
        removeClippedSubviews
      />

      {!!ongoingCall && (
        <View style={styles.callBanner}>
          <Icon name="people" size={20} color="#fff" />
          <Text style={styles.callBannerText}>
            {ongoingCall.callerName || 'Someone'} started a {ongoingCall.callType === 'video' ? 'video' : 'voice'} call
          </Text>
          <TouchableOpacity
            style={styles.joinBtn}
            onPress={() =>
              navigation.navigate('GroupCall', {
                callId: ongoingCall.callId,
                groupId,
                groupName: group?.name,
                callType: ongoingCall.callType || 'audio',
                endsAt: ongoingCall.endsAt,
              })
            }
          >
            <Text style={styles.joinText}>Join</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={[styles.inputContainer, { paddingBottom: 8, backgroundColor: colors.inputBar }]}>
        <Pressable style={styles.attachButton} onPress={() => setShowAttach(true)}>
          <Icon name="attach" size={24} color="#54656F" />
        </Pressable>
        <TextInput
          style={[styles.input, { backgroundColor: colors.input, color: colors.text }]}
          value={message}
          onChangeText={setMessage}
          placeholder="Type a message..."
          placeholderTextColor="#8696A0"
          multiline
        />
        <Pressable style={styles.sendButton} onPress={handleSendMessage}>
          <Icon name="send" size={22} color="#fff" />
        </Pressable>
      </View>
      {!keyboardOpen && <View style={{ height: insets.bottom, backgroundColor: colors.inputBar || '#111B21' }} />}

      <Modal visible={showAttach} transparent animationType="slide" onRequestClose={() => setShowAttach(false)}>
        <TouchableOpacity style={styles.attachOverlay} activeOpacity={1} onPress={() => setShowAttach(false)}>
          <View style={styles.attachSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.attachHandle} />
            <Text style={styles.attachTitle}>Share</Text>
            <View style={styles.attachGrid}>
              {[
                { label: 'Document', icon: 'document-text', color: '#5B6BFF', onPress: handlePickDocument },
                { label: 'Camera', icon: 'camera', color: '#E5395F', onPress: handleCamera },
                { label: 'Gallery', icon: 'images', color: '#9C27B0', onPress: handlePickMedia },
                { label: 'Audio', icon: 'headset', color: '#FF6D00', onPress: handlePickAudio },
                { label: 'Location', icon: 'location', color: '#1FA855', onPress: () => { setShowAttach(false); setShowLocOptions(true); } },
                { label: 'Contact', icon: 'person', color: '#039BE5', onPress: handleShareContact },
                { label: 'Poll', icon: 'stats-chart', color: '#00A66B', onPress: () => { setShowAttach(false); setShowPoll(true); } },
              ].map((item) => (
                <TouchableOpacity key={item.label} style={styles.attachOption} onPress={item.onPress} activeOpacity={0.85}>
                  <View style={[styles.attachIcon, { backgroundColor: item.color }]}>
                    <Icon name={item.icon} size={24} color="#fff" />
                  </View>
                  <Text style={styles.attachLabel}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showLocOptions} transparent animationType="slide" onRequestClose={() => setShowLocOptions(false)}>
        <TouchableOpacity style={styles.attachOverlay} activeOpacity={1} onPress={() => setShowLocOptions(false)}>
          <View style={styles.attachSheet}>
            <TouchableOpacity style={styles.locRow} onPress={sendCurrentLocation}>
              <Icon name="navigate" size={24} color="#1FA855" />
              <Text style={styles.locText}>Send your current location</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showPoll} transparent animationType="slide" onRequestClose={() => setShowPoll(false)}>
        <View style={styles.attachOverlay}>
          <View style={styles.attachSheet}>
            <Text style={styles.attachTitle}>Create poll</Text>
            <TextInput
              style={styles.pollInput}
              placeholder="Question"
              value={pollQuestion}
              onChangeText={setPollQuestion}
              placeholderTextColor="#8696A0"
            />
            {pollOptions.map((opt, i) => (
              <TextInput
                key={`g-opt-${i}`}
                style={styles.pollInput}
                placeholder={`Option ${i + 1}`}
                value={opt}
                onChangeText={(t) => {
                  const next = [...pollOptions];
                  next[i] = t;
                  setPollOptions(next);
                }}
                placeholderTextColor="#8696A0"
              />
            ))}
            {pollOptions.length < 4 && (
              <TouchableOpacity onPress={() => setPollOptions((o) => [...o, ''])}>
                <Text style={{ color: '#00A66B', fontWeight: '700', marginTop: 8 }}>Add option</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.pollSend} onPress={sendPoll}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>Send poll</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowPoll(false)}>
              <Text style={{ color: '#667781', textAlign: 'center', marginTop: 12 }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={showContactPick} transparent animationType="slide" onRequestClose={() => setShowContactPick(false)}>
        <TouchableOpacity style={styles.attachOverlay} activeOpacity={1} onPress={() => setShowContactPick(false)}>
          <View style={styles.attachSheet}>
            <Text style={styles.locText}>Share a contact</Text>
            <FlatList
              data={phoneContacts}
              keyExtractor={(c) => c.digits || c.number}
              style={{ maxHeight: 320 }}
              renderItem={({ item: person }) => (
                <TouchableOpacity
                  style={styles.locRow}
                  onPress={() => {
                    setShowContactPick(false);
                    dispatch(sendGroupMessageAsync({
                      groupId,
                      content: JSON.stringify(buildContactPayload(person)),
                      messageType: 'contact',
                    }));
                  }}
                >
                  <Text style={styles.locText}>{person.name}</Text>
                  <Text style={styles.attachLabel}>{person.number}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ECE5DD',
  },
  messagesList: {
    padding: 16,
  },
  messageContainer: {
    marginBottom: 8,
  },
  ownMessage: {
    alignItems: 'flex-end',
  },
  otherMessage: {
    alignItems: 'flex-start',
  },
  messageBubble: {
    maxWidth: '80%',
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
    backgroundColor: '#DCF8C6',
    borderTopRightRadius: 2,
  },
  otherBubble: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 2,
  },
  senderName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#00A66B',
    marginBottom: 4,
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
  messageTime: {
    fontSize: 10,
    opacity: 0.7,
  },
  fileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(7,94,84,0.08)',
    borderRadius: 10,
    padding: 10,
    minWidth: 180,
  },
  fileChipText: { marginLeft: 8, color: '#075E54', fontWeight: '600', flex: 1 },
  pollOption: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.12)',
    borderRadius: 8,
    padding: 8,
  },
  pollInput: {
    borderWidth: 1,
    borderColor: '#d1d7db',
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
    color: '#111',
  },
  pollSend: {
    marginTop: 14,
    backgroundColor: '#00A66B',
    borderRadius: 20,
    paddingVertical: 10,
    alignItems: 'center',
  },
  callBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#00A66B',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  callBannerText: {
    flex: 1,
    color: '#fff',
    marginLeft: 10,
    fontSize: 14,
  },
  joinBtn: {
    backgroundColor: '#fff',
    paddingHorizontal: 18,
    paddingVertical: 7,
    borderRadius: 18,
  },
  joinText: {
    color: '#00A66B',
    fontWeight: '700',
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
  input: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginRight: 8,
    maxHeight: 120,
    fontSize: 16,
    color: '#111',
  },
  preview: { width: 220, height: 160, borderRadius: 8, marginBottom: 4 },
  attachButton: { padding: 8 },
  attachOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  attachSheet: {
    backgroundColor: '#F7F8FA', borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 10, paddingBottom: 28, paddingHorizontal: 12,
  },
  attachHandle: {
    alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#D1D7DB', marginBottom: 10,
  },
  attachTitle: { textAlign: 'center', fontSize: 15, fontWeight: '700', color: '#54656F', marginBottom: 14 },
  attachGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start' },
  attachOption: { width: '25%', alignItems: 'center', marginBottom: 18 },
  attachIcon: {
    width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 8,
  },
  attachLabel: { fontSize: 12, color: '#3B4A54', fontWeight: '600', textAlign: 'center' },
  locRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  locText: { fontSize: 16, marginLeft: 12, color: '#111' },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A66B',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
});

export default GroupScreen;
