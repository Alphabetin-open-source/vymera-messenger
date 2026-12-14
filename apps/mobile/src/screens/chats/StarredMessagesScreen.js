import React, { useCallback, useState } from 'react';
import {
  View, Text, FlatList, StyleSheet, TouchableOpacity, ActivityIndicator, RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Ionicons';
import { getStarredMessages } from '../../services/chatService';
import { previewTextOf } from '../../utils/messagePreview';
import { formatTimeIST } from '../../utils/format';
import { openMessage } from '../../utils/e2ee';
import { useSelector } from 'react-redux';

const StarredMessagesScreen = ({ navigation }) => {
  const { user } = useSelector((state) => state.auth);
  const myId = user?._id || user?.id;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      let server = [];
      try {
        const res = await getStarredMessages();
        server = await Promise.all(
          (res?.messages || []).map(async (m) => openMessage(m, myId))
        );
      } catch (e) {
        server = [];
      }
      let local = [];
      try {
        const raw = await AsyncStorage.getItem('@starred_local');
        local = raw ? JSON.parse(raw) : [];
      } catch (e) {
        local = [];
      }
      const map = new Map();
      [...(local || []), ...(server || [])].forEach((m) => {
        const id = m?._id || m?.id;
        if (!id) return;
        const prev = map.get(id);
        map.set(id, prev ? { ...m, ...prev, content: prev.content || m.content } : m);
      });
      const list = [...map.values()].sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
      setItems(list);
    } catch (e) {
      setItems([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [myId]);

  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  const openChat = (item) => {
    const chatId = item.chatId;
    if (!chatId) return;
    navigation.navigate('Chat', { chatId });
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#00A66B" />
      </View>
    );
  }

  return (
    <FlatList
      style={styles.page}
      data={items}
      keyExtractor={(m) => String(m._id || m.id)}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      ListEmptyComponent={
        <View style={styles.center}>
          <Icon name="star-outline" size={48} color="#ccc" />
          <Text style={styles.empty}>No starred messages</Text>
          <Text style={styles.sub}>Long-press a message and tap Star to save it here.</Text>
        </View>
      }
      renderItem={({ item }) => (
        <TouchableOpacity style={styles.row} onPress={() => openChat(item)}>
          <Icon name="star" size={20} color="#F5A623" />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.who}>{item.sender?.fullName || 'Message'}</Text>
            <Text style={styles.preview} numberOfLines={2}>{previewTextOf(item)}</Text>
          </View>
          <Text style={styles.time}>{formatTimeIST(item.createdAt)}</Text>
        </TouchableOpacity>
      )}
    />
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F0F2F5' },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 80, paddingHorizontal: 24 },
  empty: { marginTop: 12, fontSize: 17, color: '#667781', fontWeight: '600' },
  sub: { marginTop: 6, fontSize: 13, color: '#8696A0', textAlign: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    marginHorizontal: 12,
    marginTop: 8,
    padding: 14,
    borderRadius: 12,
  },
  who: { fontSize: 15, fontWeight: '700', color: '#111' },
  preview: { fontSize: 14, color: '#667781', marginTop: 2 },
  time: { fontSize: 12, color: '#8696A0', marginLeft: 8 },
});

export default StarredMessagesScreen;
