import React, { useMemo, useState } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, TextInput,
  Alert, ActivityIndicator, Image, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDispatch, useSelector } from 'react-redux';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Location from 'expo-location';
import Icon from 'react-native-vector-icons/Ionicons';
import { uploadMedia } from '../../services/mediaService';
import { toAbsoluteUrl } from '../../utils/media';
import { hasChatPreview } from '../../utils/messagePreview';
import { sendMessageAsync } from '../../redux/slices/chatSlice';

const BroadcastScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const { chats } = useSelector((state) => state.chat);
  const { user } = useSelector((state) => state.auth);
  const myId = user?._id || user?.id;
  const [selected, setSelected] = useState({});
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [attachment, setAttachment] = useState(null); // { uri, mime, name, kind }
  const [locationMeta, setLocationMeta] = useState(null);

  const recipients = useMemo(() => {
    return (chats || [])
      .filter((c) => !c.isArchived && hasChatPreview(c))
      .map((c) => {
        const other = c.participants?.find((p) => (p._id || p.id) !== myId);
        return { chatId: c._id || c.id, other, chat: c };
      })
      .filter((r) => r.other);
  }, [chats, myId]);

  const selectedIds = Object.keys(selected).filter((id) => selected[id]);

  const toggle = (chatId) => {
    setSelected((prev) => ({ ...prev, [chatId]: !prev[chatId] }));
  };

  const selectAll = () => {
    const next = {};
    recipients.forEach((r) => { next[r.chatId] = true; });
    setSelected(next);
  };

  const clearAll = () => setSelected({});

  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.All,
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      const isVideo = (asset.type === 'video') || (asset.mimeType || '').startsWith('video/');
      setAttachment({
        uri: asset.uri,
        mime: asset.mimeType || (isVideo ? 'video/mp4' : 'image/jpeg'),
        name: asset.fileName || `broadcast-${Date.now()}.${isVideo ? 'mp4' : 'jpg'}`,
        kind: isVideo ? 'video' : 'image',
      });
    } catch (e) {
      Alert.alert('Broadcast', 'Could not open gallery.');
    }
  };

  const pickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
        type: '*/*',
      });
      if (result.canceled) return;
      const file = result.assets?.[0] || result;
      if (!file?.uri) return;
      setAttachment({
        uri: file.uri,
        mime: file.mimeType || 'application/octet-stream',
        name: file.name || `document-${Date.now()}`,
        kind: 'document',
      });
    } catch (e) {
      Alert.alert('Broadcast', 'Could not open the document picker.');
    }
  };

  const pickAudio = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
        type: 'audio/*',
      });
      if (result.canceled) return;
      const file = result.assets?.[0] || result;
      if (!file?.uri) return;
      setAttachment({
        uri: file.uri,
        mime: file.mimeType || 'audio/mpeg',
        name: file.name || `audio-${Date.now()}.mp3`,
        kind: 'audio',
      });
    } catch (e) {
      Alert.alert('Broadcast', 'Could not open the audio picker.');
    }
  };

  const pickLocation = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Broadcast', 'Allow location to share a pin.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setAttachment(null);
      setLocationMeta({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
    } catch (e) {
      Alert.alert('Broadcast', 'Could not read your location.');
    }
  };

  const sendBroadcast = async () => {
    const body = text.trim();
    if (!body && !attachment && !locationMeta) {
      Alert.alert('Broadcast', 'Type a message, attach a file, or share location.');
      return;
    }
    if (!selectedIds.length) {
      Alert.alert('Broadcast', 'Select at least one chat.');
      return;
    }
    setBusy(true);
    let mediaUrl = null;
    let messageType = 'text';
    let content = body || '';
    let mediaMetadata = undefined;
    try {
      if (locationMeta) {
        messageType = 'location';
        content = `${locationMeta.latitude},${locationMeta.longitude}`;
        mediaMetadata = locationMeta;
      } else if (attachment) {
        const uploaded = await uploadMedia({
          uri: attachment.uri,
          type: attachment.mime,
          name: attachment.name,
        });
        mediaUrl = uploaded.url || uploaded.mediaUrl;
        messageType = attachment.kind === 'image'
          ? 'image'
          : attachment.kind === 'video'
            ? 'video'
            : attachment.kind === 'audio'
              ? 'audio'
              : 'document';
        if (!content) {
          content = attachment.kind === 'image'
            ? 'Photo'
            : attachment.kind === 'video'
              ? 'Video'
              : attachment.kind === 'audio'
                ? 'Audio'
                : (attachment.name || 'Document');
        }
        if (attachment.kind === 'document' || attachment.kind === 'audio') {
          mediaMetadata = { fileName: attachment.name };
        }
      }
    } catch (e) {
      setBusy(false);
      Alert.alert('Broadcast', e.message || 'Could not upload the attachment.');
      return;
    }

    // WhatsApp-style: each recipient chat gets its own encrypted message
    // in history (optimistic bubble + sendMessageAsync / E2EE path).
    let ok = 0;
    let fail = 0;
    let queued = 0;
    for (const chatId of selectedIds) {
      const row = recipients.find((r) => r.chatId === chatId);
      const other = row?.other;
      const tempId = `temp-bc-${Date.now()}-${chatId.slice(0, 8)}`;
      const tempMessage = {
        _id: tempId,
        content,
        messageType,
        mediaUrl: mediaUrl || (attachment?.uri || null),
        mediaMetadata: mediaMetadata || null,
        sender: user,
        createdAt: new Date().toISOString(),
        status: 'sending',
      };
      dispatch({ type: 'chat/addMessage', payload: { chatId, message: tempMessage } });
      try {
        const result = await dispatch(sendMessageAsync({
          chatId,
          content,
          messageType,
          ...(mediaUrl ? { mediaUrl } : {}),
          ...(mediaMetadata ? { mediaMetadata } : {}),
          tempId,
          recipientId: other?._id || other?.id,
          recipientKey: other?.e2eePublicKey,
        }));
        if (sendMessageAsync.fulfilled.match(result)) {
          ok += 1;
        } else if (result.payload === 'offline' || result.payload === 'retry') {
          queued += 1;
          ok += 1;
        } else {
          fail += 1;
        }
      } catch (e) {
        fail += 1;
      }
    }
    setBusy(false);
    if (ok) {
      setText('');
      setAttachment(null);
      setLocationMeta(null);
    }
    const detail = queued
      ? `Sent to ${ok - queued} chats, ${queued} queued until you're back online.${fail ? ` ${fail} failed.` : ''}`
      : (fail ? `Sent to ${ok} chats. ${fail} failed.` : `Sent to ${ok} chats.`);
    Alert.alert(
      'Broadcast',
      detail,
      [{ text: 'OK', onPress: () => (ok ? navigation.goBack() : null) }]
    );
  };

  const footerPad = Math.max(insets.bottom, 12);

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={88}
    >
      <View style={styles.composer}>
        <Text style={styles.hint}>
          One message to many chats — text, photo, video, document, audio or location.
        </Text>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder="Write your broadcast message"
          placeholderTextColor="#8696A0"
          multiline
        />
        <View style={styles.attachRow}>
          <TouchableOpacity style={styles.attachChip} onPress={() => { setLocationMeta(null); pickImage(); }}>
            <Icon name="image-outline" size={18} color="#00A66B" />
            <Text style={styles.attachChipText}>Media</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.attachChip} onPress={() => { setLocationMeta(null); pickDocument(); }}>
            <Icon name="document-attach-outline" size={18} color="#00A66B" />
            <Text style={styles.attachChipText}>File</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.attachChip} onPress={() => { setLocationMeta(null); pickAudio(); }}>
            <Icon name="musical-notes-outline" size={18} color="#00A66B" />
            <Text style={styles.attachChipText}>Audio</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.attachChip} onPress={pickLocation}>
            <Icon name="location-outline" size={18} color="#00A66B" />
            <Text style={styles.attachChipText}>Location</Text>
          </TouchableOpacity>
          {(!!attachment || !!locationMeta) && (
            <TouchableOpacity style={styles.clearChip} onPress={() => { setAttachment(null); setLocationMeta(null); }}>
              <Icon name="close-circle" size={18} color="#FF3B30" />
            </TouchableOpacity>
          )}
        </View>
        {!!attachment && (
          <View style={styles.attachPreview}>
            {attachment.kind === 'image' ? (
              <Image source={{ uri: attachment.uri }} style={styles.attachThumb} />
            ) : (
              <View style={styles.attachFileIcon}>
                <Icon
                  name={
                    attachment.kind === 'video'
                      ? 'videocam-outline'
                      : attachment.kind === 'audio'
                        ? 'musical-notes-outline'
                        : 'document-text-outline'
                  }
                  size={22}
                  color="#fff"
                />
              </View>
            )}
            <Text style={styles.attachName} numberOfLines={2}>{attachment.name}</Text>
          </View>
        )}
        {!!locationMeta && (
          <View style={styles.attachPreview}>
            <View style={styles.attachFileIcon}>
              <Icon name="location" size={22} color="#fff" />
            </View>
            <Text style={styles.attachName} numberOfLines={2}>
              Current location · {locationMeta.latitude.toFixed(4)}, {locationMeta.longitude.toFixed(4)}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.listHeader}>
        <Text style={styles.count}>{selectedIds.length} of {recipients.length} selected</Text>
        <View style={{ flexDirection: 'row' }}>
          <TouchableOpacity onPress={selectAll} style={styles.linkBtn}>
            <Text style={styles.linkText}>Select all</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={clearAll} style={styles.linkBtn}>
            <Text style={styles.linkText}>Clear</Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        style={{ flex: 1 }}
        data={recipients}
        keyExtractor={(r) => r.chatId}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12 }}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const on = !!selected[item.chatId];
          return (
            <TouchableOpacity
              style={[styles.row, on && styles.rowOn]}
              onPress={() => toggle(item.chatId)}
              activeOpacity={0.8}
            >
              <View style={styles.avatar}>
                {item.other?.profilePicture ? (
                  <Image source={{ uri: toAbsoluteUrl(item.other.profilePicture) }} style={styles.avatarImg} />
                ) : (
                  <View style={styles.avatarPh}>
                    <Text style={styles.avatarText}>{item.other?.fullName?.charAt(0) || '?'}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.name}>{item.other?.fullName || 'Chat'}</Text>
              <Icon name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? '#00A66B' : '#8696A0'} />
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={<Text style={styles.empty}>No chats to broadcast to yet.</Text>}
      />

      <View style={[styles.footer, { paddingBottom: footerPad }]}>
        <TouchableOpacity
          style={[styles.sendBtn, busy && { opacity: 0.7 }, (!selectedIds.length || busy) && styles.sendBtnDisabled]}
          onPress={sendBroadcast}
          disabled={busy}
        >
          {busy ? <ActivityIndicator color="#fff" /> : (
            <>
              <Icon name="megaphone-outline" size={20} color="#fff" />
              <Text style={styles.sendText}>
                Send broadcast{selectedIds.length ? ` (${selectedIds.length})` : ''}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F0F2F5' },
  composer: {
    marginHorizontal: 12,
    marginTop: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
  },
  hint: { color: '#667781', marginBottom: 10, lineHeight: 20, fontSize: 13 },
  input: {
    backgroundColor: '#F0F2F5',
    borderRadius: 12,
    minHeight: 72,
    maxHeight: 120,
    padding: 12,
    fontSize: 16,
    color: '#111',
    textAlignVertical: 'top',
  },
  attachRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, flexWrap: 'wrap' },
  attachChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
    marginBottom: 4,
  },
  attachChipText: { color: '#00A66B', fontWeight: '700', marginLeft: 6, fontSize: 13 },
  clearChip: { marginBottom: 4 },
  attachPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    backgroundColor: '#F0F2F5',
    borderRadius: 12,
    padding: 8,
  },
  attachThumb: { width: 48, height: 48, borderRadius: 8 },
  attachFileIcon: {
    width: 48, height: 48, borderRadius: 8, backgroundColor: '#00A66B',
    alignItems: 'center', justifyContent: 'center',
  },
  attachName: { flex: 1, marginLeft: 10, color: '#111', fontWeight: '600' },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  count: { color: '#54656F', fontWeight: '700' },
  linkBtn: { marginLeft: 14 },
  linkText: { color: '#00A66B', fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
  },
  rowOn: { borderWidth: 1, borderColor: '#00A66B' },
  avatar: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', marginRight: 12 },
  avatarImg: { width: '100%', height: '100%' },
  avatarPh: { flex: 1, backgroundColor: '#00A66B', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '700' },
  name: { flex: 1, fontSize: 16, color: '#111', fontWeight: '600' },
  empty: { textAlign: 'center', color: '#8696A0', marginTop: 40 },
  footer: {
    backgroundColor: '#F0F2F5',
    paddingHorizontal: 12,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#D1D7DB',
  },
  sendBtn: {
    backgroundColor: '#00A66B',
    borderRadius: 14,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: '#8FBFAB' },
  sendText: { color: '#fff', fontWeight: '700', marginLeft: 8, fontSize: 16 },
});

export default BroadcastScreen;
