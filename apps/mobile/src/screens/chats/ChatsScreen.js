import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Image,
  RefreshControl,
  TextInput,
  AppState,
  Modal,
  Pressable,
  BackHandler,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getChatsAsync, getMessagesAsync, hydrateChats, patchChat } from '../../redux/slices/chatSlice';
import { useSocket } from '../../context/SocketContext';
import Icon from 'react-native-vector-icons/Ionicons';
import { formatTimeIST } from '../../utils/format';
import { useTheme } from '../../context/ThemeContext';
import { toAbsoluteUrl } from '../../utils/media';
import { pinChat, muteChat, archiveChat, favoriteChat } from '../../services/chatService';
import { previewTextOf, hasChatPreview } from '../../utils/messagePreview';

const ChatsScreen = ({ navigation }) => {
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [listFilter, setListFilter] = useState('all'); // all | favorites | muted | archived
  const [actionChat, setActionChat] = useState(null);
  const dispatch = useDispatch();
  const { chats } = useSelector((state) => state.chat);
  const { user } = useSelector((state) => state.auth);
  const socket = useSocket();

  const closeActions = useCallback(() => setActionChat(null), []);

  const pullChats = useCallback(() => {
    dispatch(getChatsAsync()).then((res) => {
      const list = res?.payload;
      if (!Array.isArray(list)) return;
      list.forEach((chat) => {
        if (!chat?.pendingDelivery) return;
        const id = chat._id || chat.id;
        if (id) dispatch(getMessagesAsync({ chatId: id, page: 1 }));
      });
    }).catch(() => {});
  }, [dispatch]);

  useEffect(() => {
    AsyncStorage.getItem('@cache_chats')
      .then((raw) => {
        if (raw) dispatch(hydrateChats(JSON.parse(raw)));
      })
      .catch(() => {})
      .finally(() => pullChats());
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') pullChats();
    });
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') pullChats();
    }, 15000);
    return () => {
      sub.remove();
      clearInterval(poll);
    };
  }, [dispatch, pullChats]);

  useEffect(() => {
    if (!chats?.length) return;
    AsyncStorage.getItem('@cache_chats')
      .then((raw) => {
        const old = raw ? JSON.parse(raw) : [];
        const map = new Map((Array.isArray(old) ? old : []).map((c) => [c._id || c.id, c]));
        chats.forEach((c) => {
          const id = c._id || c.id;
          const prev = map.get(id);
          if (prev?.lastMessage?.content && !c.lastMessage?.content) {
            map.set(id, { ...c, lastMessage: prev.lastMessage });
          } else {
            map.set(id, c);
          }
        });
        return AsyncStorage.setItem('@cache_chats', JSON.stringify([...map.values()].slice(0, 80)));
      })
      .catch(() => {});
  }, [chats]);

  useEffect(() => {
    const socketInstance = socket?.socket;
    if (!socketInstance) return;
    const refresh = () => pullChats();
    socketInstance.on('new-message', refresh);
    socketInstance.on('connect', refresh);
    return () => {
      socketInstance.off('new-message', refresh);
      socketInstance.off('connect', refresh);
    };
  }, [socket?.socket, dispatch]);

  // Hardware back must leave selection / action sheet, not trap the user.
  useEffect(() => {
    if (!actionChat) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeActions();
      return true;
    });
    return () => sub.remove();
  }, [actionChat, closeActions]);

  const onRefresh = () => {
    setRefreshing(true);
    dispatch(getChatsAsync()).then(() => setRefreshing(false));
  };

  const currentUserId = user?._id || user?.id;

  const runChatAction = async (item, field, next, apiCall) => {
    const chatId = item._id || item.id;
    dispatch(patchChat({ chatId, [field]: next }));
    closeActions();
    try {
      await apiCall(chatId, next);
    } catch (e) {
      dispatch(patchChat({ chatId, [field]: !next }));
    }
  };

  const visibleChats = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const list = [...(chats || [])].sort((a, b) => {
      if (!!b.isPinned !== !!a.isPinned) return (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
      const ta = Date.parse(a.lastMessage?.createdAt || a.lastMessageAt || '') || 0;
      const tb = Date.parse(b.lastMessage?.createdAt || b.lastMessageAt || '') || 0;
      return tb - ta;
    });
    let withHistory = list.filter((item) => hasChatPreview(item));
    if (listFilter === 'archived') {
      withHistory = withHistory.filter((item) => !!item.isArchived);
    } else {
      withHistory = withHistory.filter((item) => !item.isArchived);
      if (listFilter === 'favorites') withHistory = withHistory.filter((item) => !!item.isFavorite);
      if (listFilter === 'muted') withHistory = withHistory.filter((item) => !!item.isMuted);
    }
    if (!q) return withHistory;
    return withHistory.filter((item) => {
      const other = item.participants?.find((p) => (p._id || p.id) !== currentUserId);
      const name = (other?.fullName || other?.username || '').toLowerCase();
      const phone = String(other?.mobileNumber || '');
      const phoneDigits = phone.replace(/\D/g, '');
      return name.includes(q) || (digits.length > 0 && phoneDigits.includes(digits));
    });
  }, [chats, query, currentUserId, listFilter]);

  const actionOther = actionChat
    ? actionChat.participants?.find((p) => (p._id || p.id) !== currentUserId)
    : null;

  const renderChatItem = ({ item }) => {
    const otherUser = item.participants?.find((p) => (p._id || p.id) !== currentUserId);
    const selected = !!(actionChat && (actionChat._id || actionChat.id) === (item._id || item.id));

    return (
      <TouchableOpacity
        style={[
          styles.chatItem,
          { backgroundColor: selected ? colors.search || '#E7F8F0' : colors.bg, borderBottomColor: colors.border },
        ]}
        onPress={() => {
          if (actionChat) {
            closeActions();
            return;
          }
          navigation.navigate('Chat', { chatId: item._id, otherUser });
          socket?.joinChat(item._id);
        }}
        onLongPress={() => setActionChat(item)}
        delayLongPress={280}
      >
        <View style={styles.avatar}>
          {otherUser?.profilePicture ? (
            <Image source={{ uri: toAbsoluteUrl(otherUser.profilePicture) }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarText}>
                {otherUser?.fullName?.charAt(0) || 'U'}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.chatInfo}>
          <View style={styles.chatHeader}>
            <Text style={[styles.username, { color: colors.text }]}>{otherUser?.fullName || 'Unknown'}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {!!item.isFavorite && <Icon name="star" size={14} color="#F5A623" style={{ marginRight: 6 }} />}
              {!!item.isPinned && <Icon name="pin" size={14} color="#8696A0" style={{ marginRight: 6 }} />}
              {!!item.isMuted && <Icon name="notifications-off" size={14} color="#8696A0" style={{ marginRight: 6 }} />}
              {!!item.lastMessage && (
                <Text style={styles.time}>
                  {formatTimeIST(item.lastMessage.createdAt)}
                </Text>
              )}
            </View>
          </View>

          <View style={styles.messagePreview}>
            <View style={styles.previewRow}>
              {(() => {
                const lm = item.lastMessage;
                if (!lm) return null;
                const senderId = lm.sender?._id || lm.sender?.id || lm.senderId;
                const mine = senderId && senderId === currentUserId;
                if (!mine || lm.messageType === 'call') return null;
                const status = lm.status || 'sent';
                const icon = status === 'read'
                  ? 'checkmark-done'
                  : status === 'delivered'
                    ? 'checkmark-done'
                    : status === 'failed'
                      ? 'alert-circle'
                      : status === 'sending'
                        ? 'time'
                        : 'checkmark';
                const color = status === 'read' ? '#53BDEB' : status === 'failed' ? '#FF3B30' : '#8696A0';
                return <Icon name={icon} size={16} color={color} style={{ marginRight: 4 }} />;
              })()}
              <Text style={[styles.lastMessage, { color: colors.sub, flex: 1 }]} numberOfLines={1}>
                {(() => {
                  const lm = item.lastMessage;
                  if (!lm) return 'No messages yet';
                  const senderId = lm.sender?._id || lm.sender?.id || lm.senderId;
                  const mine = senderId && senderId === currentUserId;
                  const text = previewTextOf(lm);
                  if (mine && lm.messageType !== 'call') return `You: ${text}`;
                  return text;
                })()}
              </Text>
            </View>
            {(item.unreadCount?.[currentUserId] || item.unreadForUser || 0) > 0 && (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadCount}>
                  {item.unreadCount?.[currentUserId] || item.unreadForUser}
                </Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  React.useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        actionChat ? (
          <TouchableOpacity onPress={closeActions} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Icon name="close" size={26} color="#fff" style={{ marginRight: 16 }} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={() => navigation.navigate('SearchUsers')}>
            <Icon name="search" size={24} color="#fff" style={{ marginRight: 16 }} />
          </TouchableOpacity>
        )
      ),
      title: actionChat ? '1 selected' : 'Vymera',
      headerTitleStyle: { fontWeight: '800', fontSize: 22, letterSpacing: 0.2 },
    });
  }, [navigation, actionChat, closeActions]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.searchWrap, { backgroundColor: colors.search }]}>
        <Icon name="search" size={18} color="#667781" />
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          value={query}
          onChangeText={setQuery}
          placeholder="Search name or mobile number"
          placeholderTextColor="#8696a0"
          autoCorrect={false}
          autoCapitalize="none"
        />
        {!!query && (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Icon name="close-circle" size={18} color="#8696a0" />
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.filterRow}>
        {[
          { id: 'all', label: 'All' },
          { id: 'favorites', label: 'Favorites' },
          { id: 'muted', label: 'Muted' },
          { id: 'archived', label: 'Archived' },
        ].map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={[styles.filterChip, listFilter === tab.id && styles.filterChipOn]}
            onPress={() => setListFilter(tab.id)}
          >
            <Text style={[styles.filterText, listFilter === tab.id && styles.filterTextOn]}>{tab.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <FlatList
        data={visibleChats}
        renderItem={renderChatItem}
        keyExtractor={(item) => item._id}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Icon name="chatbubbles-outline" size={64} color="#ccc" />
            <Text style={styles.emptyText}>
              {query
                ? 'No matching chats'
                : listFilter === 'favorites'
                  ? 'No favorite chats'
                  : listFilter === 'muted'
                    ? 'No muted chats'
                    : listFilter === 'archived'
                      ? 'No archived chats'
                      : 'No chats yet'}
            </Text>
            <Text style={styles.emptySubtext}>
              {query
                ? 'Search only looks through your chats'
                : listFilter === 'favorites'
                  ? 'Long-press a chat and tap Favorite'
                  : listFilter === 'archived'
                    ? 'Long-press a chat and tap Archive'
                    : 'Chats stay on this phone. Logout removes them.'}
            </Text>
          </View>
        }
      />

      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('SearchUsers')}
      >
        <Icon name="add" size={24} color="#fff" />
      </TouchableOpacity>

      <Modal
        visible={!!actionChat}
        transparent
        animationType="fade"
        onRequestClose={closeActions}
      >
        <Pressable style={styles.sheetBackdrop} onPress={closeActions}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle} numberOfLines={1}>
                {actionOther?.fullName || 'Chat'}
              </Text>
              <TouchableOpacity onPress={closeActions} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Icon name="close" size={22} color="#54656F" />
              </TouchableOpacity>
            </View>

            {actionChat && ([
              {
                icon: actionChat.isFavorite ? 'star' : 'star-outline',
                color: '#F5A623',
                label: actionChat.isFavorite ? 'Unfavorite' : 'Favorite',
                onPress: () => runChatAction(actionChat, 'isFavorite', !actionChat.isFavorite, favoriteChat),
              },
              {
                icon: actionChat.isPinned ? 'pin' : 'pin-outline',
                color: '#075E54',
                label: actionChat.isPinned ? 'Unpin' : 'Pin chat',
                onPress: () => runChatAction(actionChat, 'isPinned', !actionChat.isPinned, pinChat),
              },
              {
                icon: actionChat.isMuted ? 'notifications' : 'notifications-off-outline',
                color: '#54656F',
                label: actionChat.isMuted ? 'Unmute' : 'Mute notifications',
                onPress: () => runChatAction(actionChat, 'isMuted', !actionChat.isMuted, muteChat),
              },
              {
                icon: actionChat.isArchived ? 'archive' : 'archive-outline',
                color: '#54656F',
                label: actionChat.isArchived ? 'Unarchive' : 'Archive',
                onPress: () => runChatAction(actionChat, 'isArchived', !actionChat.isArchived, archiveChat),
              },
            ]).map((row) => (
              <TouchableOpacity key={row.label} style={styles.sheetRow} onPress={row.onPress}>
                <Icon name={row.icon} size={22} color={row.color} />
                <Text style={styles.sheetRowText}>{row.label}</Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity style={[styles.sheetRow, styles.sheetCancel]} onPress={closeActions}>
              <Icon name="close-circle-outline" size={22} color="#FF3B30" />
              <Text style={[styles.sheetRowText, { color: '#FF3B30' }]}>Cancel</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginVertical: 8,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f0f2f5',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    marginBottom: 4,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#E9EDEF',
    marginRight: 8,
    marginBottom: 6,
  },
  filterChipOn: {
    backgroundColor: '#00A66B',
  },
  filterText: {
    fontSize: 13,
    color: '#54656F',
    fontWeight: '600',
  },
  filterTextOn: {
    color: '#fff',
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 15,
    color: '#111',
    paddingVertical: 0,
  },
  chatItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ececec',
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    marginRight: 12,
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
    fontSize: 24,
    fontWeight: 'bold',
  },
  chatInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  chatHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  username: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
    flex: 1,
    marginRight: 8,
  },
  time: {
    fontSize: 12,
    color: '#999',
  },
  messagePreview: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  lastMessage: {
    fontSize: 13,
    color: '#667781',
    flex: 1,
    marginRight: 8,
  },
  unreadBadge: {
    backgroundColor: '#00A66B',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    minWidth: 24,
    alignItems: 'center',
  },
  unreadCount: {
    color: '#fff',
    fontSize: 12,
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
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingBottom: 24,
    paddingHorizontal: 8,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D7DB',
    marginTop: 10,
    marginBottom: 6,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sheetTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: '#111',
    marginRight: 12,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  sheetRowText: {
    marginLeft: 14,
    fontSize: 16,
    color: '#111',
    fontWeight: '500',
  },
  sheetCancel: {
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E9EDEF',
  },
});

export default ChatsScreen;
