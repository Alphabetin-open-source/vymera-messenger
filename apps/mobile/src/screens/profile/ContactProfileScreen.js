import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Image, ScrollView, Alert, FlatList, Dimensions,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/Ionicons';
import { initiateCallAsync } from '../../redux/slices/callSlice';
import { createChatAsync, clearChatMessages, patchChat } from '../../redux/slices/chatSlice';
import { blockUser, unblockUser, reportUser, getBlockedUsers } from '../../services/userService';
import { setChatAutoDelete, clearChat } from '../../services/chatService';
import { useSocket } from '../../context/SocketContext';
import { toAbsoluteUrl } from '../../utils/media';

const MEDIA_TYPES = new Set(['image', 'video', 'document']);
const TILE = (Dimensions.get('window').width - 48) / 3;

// WhatsApp-style "Contact info" — opened by tapping a user's name/avatar.
const ContactProfileScreen = ({ route, navigation }) => {
  const {
    peerId, peerName, peerAvatar, peerUsername, peerPhone, chatId, peerAbout,
  } = route.params || {};

  const dispatch = useDispatch();
  const socket = useSocket();
  const { user } = useSelector((state) => state.auth);
  const { messages, chats } = useSelector((state) => state.chat);
  const myId = user?._id || user?.id;
  const [blocked, setBlocked] = useState(false);

  const chat = useMemo(
    () => (chats || []).find((c) => (c._id || c.id) === chatId),
    [chats, chatId]
  );
  const autoDeleteDays = Number(chat?.autoDeleteDays || 0);

  const media = useMemo(() => {
    const list = (chatId && messages?.[chatId]) || [];
    return list
      .filter((m) => MEDIA_TYPES.has(m.messageType) && (m.mediaUrl || m.content))
      .slice()
      .reverse()
      .slice(0, 60);
  }, [messages, chatId]);

  useEffect(() => {
    if (!peerId) return;
    getBlockedUsers()
      .then((res) => {
        const ids = (res?.blockedUsers || []).map((u) => u._id || u.id);
        setBlocked(ids.includes(peerId));
      })
      .catch(() => {});
  }, [peerId]);

  const startCall = async (callType) => {
    if (!peerId) return;
    const result = await dispatch(initiateCallAsync({ userId: peerId, callType }));
    if (initiateCallAsync.fulfilled.match(result)) {
      const call = result.payload;
      socket?.initiateCall({ userId: peerId, callType, callId: call._id });
      navigation.navigate('Call', {
        callId: call._id, peerId,
        peerName, peerAvatar,
        callType, isCaller: true,
      });
    } else {
      Alert.alert('Error', result.payload || 'Could not start the call');
    }
  };

  const openChat = async () => {
    if (!peerId) return;
    if (chatId) {
      navigation.navigate('Chat', {
        chatId,
        otherUser: { id: peerId, _id: peerId, fullName: peerName, profilePicture: peerAvatar, username: peerUsername },
      });
      return;
    }
    const result = await dispatch(createChatAsync(peerId));
    const next = result.payload?.chat || result.payload;
    const newChatId = next?._id || next?.id;
    if (createChatAsync.fulfilled.match(result) && newChatId) {
      navigation.navigate('Chat', {
        chatId: newChatId,
        otherUser: { id: peerId, _id: peerId, fullName: peerName, profilePicture: peerAvatar, username: peerUsername },
      });
      return;
    }
    Alert.alert('Message', 'Could not open this chat. Try again.');
  };

  const sendProfileReport = async (reason) => {
    try {
      await reportUser({ reportedId: peerId, reason, reportType: 'profile' });
      Alert.alert('Report sent', 'Thanks. Our team will review this report.');
    } catch (e) {
      Alert.alert('Error', 'Could not send the report. Try again.');
    }
  };

  const reportProfile = () => {
    Alert.alert('Report profile', 'Why are you reporting this profile?', [
      { text: 'Spam', onPress: () => sendProfileReport('spam') },
      { text: 'Harassment', onPress: () => sendProfileReport('harassment') },
      {
        text: 'More',
        onPress: () => Alert.alert('Report profile', 'Choose a reason', [
          { text: 'Abuse', onPress: () => sendProfileReport('abuse') },
          { text: 'Impersonation', onPress: () => sendProfileReport('impersonation') },
          { text: 'Cancel', style: 'cancel' },
        ]),
      },
    ]);
  };

  const toggleBlock = () => {
    const name = peerName || 'this user';
    Alert.alert(
      blocked ? 'Unblock' : 'Block',
      blocked
        ? `${name} will be able to message and call you again.`
        : `${name} will not be able to message or call you. You can unblock them later from Privacy.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: blocked ? 'Unblock' : 'Block',
          style: 'destructive',
          onPress: async () => {
            try {
              if (blocked) {
                await unblockUser(peerId);
                setBlocked(false);
              } else {
                await blockUser(peerId);
                setBlocked(true);
              }
            } catch (e) {
              Alert.alert('Block', e?.response?.data?.message || 'Could not update block status.');
            }
          },
        },
      ]
    );
  };

  const pickAutoDelete = () => {
    if (!chatId) {
      Alert.alert('Auto-delete', 'Open this chat once before setting a timer.');
      return;
    }
    Alert.alert('Disappearing messages', 'Delete messages older than:', [
      { text: 'Off', onPress: () => applyAutoDelete(0) },
      { text: '7 days', onPress: () => applyAutoDelete(7) },
      { text: '30 days', onPress: () => applyAutoDelete(30) },
      { text: '90 days', onPress: () => applyAutoDelete(90) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const applyAutoDelete = async (days) => {
    dispatch(patchChat({ chatId, autoDeleteDays: days }));
    try {
      await setChatAutoDelete(chatId, days);
      Alert.alert(
        'Auto-delete',
        days ? `Messages older than ${days} days will be removed.` : 'Auto-delete turned off.'
      );
    } catch (e) {
      dispatch(patchChat({ chatId, autoDeleteDays }));
      Alert.alert('Auto-delete', 'Could not update this setting.');
    }
  };

  const confirmClear = () => {
    if (!chatId) return;
    Alert.alert('Clear chat?', 'Deletes all messages in this chat for everyone on the server copy.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            await clearChat(chatId);
            dispatch(clearChatMessages({ chatId }));
            Alert.alert('Cleared', 'Chat messages removed.');
          } catch (e) {
            Alert.alert('Clear chat', 'Could not clear this chat.');
          }
        },
      },
    ]);
  };

  const openMedia = (item) => {
    const url = toAbsoluteUrl(item.mediaUrl || item.content);
    if (!url) return;
    if (item.messageType === 'image' || item.messageType === 'video') {
      navigation.navigate('MediaViewer', {
        uri: url,
        mediaType: item.messageType,
        title: peerName || 'Media',
      });
      return;
    }
    Alert.alert(item.messageType === 'document' ? 'Document' : 'Media', item.content || url);
  };

  const autoLabel = autoDeleteDays ? `${autoDeleteDays} days` : 'Off';

  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.avatar}>
          {peerAvatar ? (
            <Image source={{ uri: toAbsoluteUrl(peerAvatar) }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarText}>
                {(peerName || 'U').charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
        </View>
        <Text style={styles.name}>{peerName || 'Unknown'}</Text>
        {!!peerUsername && <Text style={styles.username}>@{peerUsername}</Text>}
        {!!peerPhone && <Text style={styles.phone}>{peerPhone}</Text>}
      </View>

      <View style={styles.actions}>
        <TouchableOpacity style={styles.action} onPress={() => startCall('audio')}>
          <View style={styles.actionIcon}>
            <Icon name="call" size={22} color="#00A66B" />
          </View>
          <Text style={styles.actionLabel}>Audio</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.action} onPress={() => startCall('video')}>
          <View style={styles.actionIcon}>
            <Icon name="videocam" size={22} color="#00A66B" />
          </View>
          <Text style={styles.actionLabel}>Video</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.action} onPress={openChat}>
          <View style={styles.actionIcon}>
            <Icon name="chatbubble" size={22} color="#00A66B" />
          </View>
          <Text style={styles.actionLabel}>Message</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.action}
          onPress={() => navigation.navigate('SearchUsers')}
        >
          <View style={styles.actionIcon}>
            <Icon name="search" size={22} color="#00A66B" />
          </View>
          <Text style={styles.actionLabel}>Search</Text>
        </TouchableOpacity>
      </View>

      {!!peerAbout && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>About</Text>
          <Text style={styles.sectionText}>{peerAbout}</Text>
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Media, links and docs</Text>
        {media.length === 0 ? (
          <Text style={styles.emptyMedia}>No shared media in this chat yet.</Text>
        ) : (
          <FlatList
            data={media}
            horizontal
            keyExtractor={(m) => m._id || m.id}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => {
              const uri = toAbsoluteUrl(item.mediaUrl || item.content);
              if (item.messageType === 'image' && uri) {
                return (
                  <TouchableOpacity onPress={() => openMedia(item)}>
                    <Image source={{ uri }} style={styles.mediaTile} />
                  </TouchableOpacity>
                );
              }
              return (
                <TouchableOpacity style={styles.docTile} onPress={() => openMedia(item)}>
                  <Icon
                    name={item.messageType === 'video' ? 'videocam' : 'document-text'}
                    size={22}
                    color="#075E54"
                  />
                </TouchableOpacity>
              );
            }}
          />
        )}
      </View>

      <View style={styles.section}>
        <TouchableOpacity style={styles.optionRow} onPress={pickAutoDelete}>
          <Icon name="timer-outline" size={22} color="#075E54" />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.optionDark}>Disappearing messages</Text>
            <Text style={styles.optionSub}>{autoLabel}</Text>
          </View>
          <Icon name="chevron-forward" size={18} color="#8696A0" />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.optionRow, { marginTop: 14 }]} onPress={confirmClear}>
          <Icon name="trash-outline" size={22} color="#FF3B30" />
          <Text style={[styles.optionText, { marginLeft: 12 }]}>Clear chat</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.section}>
        <TouchableOpacity style={styles.optionRow} onPress={reportProfile}>
          <Icon name="flag-outline" size={22} color="#FF3B30" />
          <Text style={styles.optionText}>Report {peerName || 'user'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.optionRow, { marginTop: 14 }]} onPress={toggleBlock}>
          <Icon
            name={blocked ? 'checkmark-circle' : 'ban-outline'}
            size={22}
            color="#FF3B30"
          />
          <Text style={styles.optionText}>
            {blocked ? `Unblock ${peerName || 'user'}` : `Block ${peerName || 'user'}`}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  header: { alignItems: 'center', backgroundColor: '#fff', paddingVertical: 28, paddingHorizontal: 24 },
  avatar: { width: 120, height: 120, borderRadius: 60, overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarPlaceholder: {
    width: '100%', height: '100%', backgroundColor: '#00A66B',
    justifyContent: 'center', alignItems: 'center',
  },
  avatarText: { color: '#fff', fontSize: 48, fontWeight: 'bold' },
  name: { fontSize: 22, fontWeight: '700', marginTop: 12, textAlign: 'center' },
  username: { fontSize: 15, color: '#00A66B', marginTop: 2, textAlign: 'center' },
  phone: { fontSize: 14, color: '#888', marginTop: 2, textAlign: 'center' },
  actions: {
    flexDirection: 'row', justifyContent: 'space-around',
    backgroundColor: '#fff', paddingVertical: 14, marginTop: 8,
  },
  action: { alignItems: 'center' },
  actionIcon: {
    width: 46, height: 46, borderRadius: 23, backgroundColor: '#EAF4FF',
    justifyContent: 'center', alignItems: 'center', marginBottom: 4,
  },
  actionLabel: { fontSize: 12, color: '#00A66B' },
  section: { backgroundColor: '#fff', marginTop: 8, padding: 16 },
  sectionTitle: { fontSize: 13, color: '#888', marginBottom: 10 },
  sectionText: { fontSize: 15, color: '#111', textAlign: 'center', lineHeight: 21 },
  emptyMedia: { color: '#8696A0', fontSize: 14 },
  mediaTile: { width: TILE, height: TILE, borderRadius: 8, marginRight: 8, backgroundColor: '#E9EDEF' },
  docTile: {
    width: TILE, height: TILE, borderRadius: 8, marginRight: 8,
    backgroundColor: '#E9EDEF', alignItems: 'center', justifyContent: 'center',
  },
  optionRow: { flexDirection: 'row', alignItems: 'center' },
  optionText: { fontSize: 15, color: '#FF3B30' },
  optionDark: { fontSize: 15, color: '#111', fontWeight: '600' },
  optionSub: { fontSize: 13, color: '#667781', marginTop: 2 },
});

export default ContactProfileScreen;
