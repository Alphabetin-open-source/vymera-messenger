import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  Image,
  ActivityIndicator,
  Alert,
  Linking,
  Share,
  AppState,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { searchUsersAsync } from '../../redux/slices/userSlice';
import { createChatAsync } from '../../redux/slices/chatSlice';
import { initiateCallAsync } from '../../redux/slices/callSlice';
import { useSocket } from '../../context/SocketContext';
import Icon from 'react-native-vector-icons/Ionicons';
import { matchContacts } from '../../services/userService';
import { requestContactsAccess, loadDeviceContacts } from '../../utils/deviceContacts';
import { toAbsoluteUrl } from '../../utils/media';

const SearchUsersScreen = ({ navigation }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState(null);
  const [book, setBook] = useState([]);
  const [onVymera, setOnVymera] = useState({});
  const [access, setAccess] = useState('unknown');
  const [syncing, setSyncing] = useState(false);
  const dispatch = useDispatch();
  const { searchResults, isLoading } = useSelector((state) => state.user);
  const { user } = useSelector((state) => state.auth);
  const socket = useSocket();

  const syncPhoneContacts = useCallback(async () => {
    setSyncing(true);
    try {
      const status = await requestContactsAccess();
      setAccess(status);
      if (status !== 'granted') {
        setBook([]);
        setOnVymera({});
        return;
      }
      const rows = await loadDeviceContacts();
      rows.sort((a, b) => a.name.localeCompare(b.name));
      setBook(rows);
      try {
        const result = await matchContacts(rows.map((c) => c.digits));
        const found = {};
        (result.users || []).forEach((u) => {
          if (u.matchedDigits) found[u.matchedDigits] = u;
        });
        setOnVymera(found);
      } catch (e) {
        setOnVymera({});
      }
    } catch (e) {
      setAccess('denied');
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    syncPhoneContacts();
    navigation.setOptions({ title: 'Select contact' });
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncPhoneContacts();
    });
    return () => sub.remove();
  }, [navigation, syncPhoneContacts]);

  // Auto-search when query changes (debounced)
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (searchQuery.trim().length >= 2) {
        handleSearch();
      }
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [searchQuery]);

  const handleSearch = () => {
    if (searchQuery.trim()) {
      setError(null);
      dispatch(searchUsersAsync(searchQuery))
        .unwrap()
        .catch((err) => {
          setError(typeof err === 'string' ? err : 'Search failed');
        });
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const filteredBook = book.filter((c) => {
    if (!q) return true;
    const name = c.name.toLowerCase();
    return name.includes(q) || (qDigits && c.digits.includes(qDigits));
  });
  const onApp = filteredBook.filter((c) => onVymera[c.digits]);
  const invite = filteredBook.filter((c) => !onVymera[c.digits]);
  const rows = [];
  if (onApp.length) {
    rows.push({ kind: 'header', id: 'on', title: 'Contacts on Vymera' });
    onApp.forEach((c) => rows.push({ kind: 'contact', id: `v-${c.digits}`, contact: c, user: onVymera[c.digits] }));
  }
  if (invite.length) {
    rows.push({ kind: 'header', id: 'invite', title: 'Invite to Vymera' });
    invite.forEach((c) => rows.push({ kind: 'contact', id: `i-${c.digits}`, contact: c, user: null }));
  }
  const knownIds = new Set(Object.values(onVymera).map((u) => u._id));
  if (q.length >= 2) {
    (searchResults || []).filter((u) => u._id && !knownIds.has(u._id)).forEach((u) => {
      rows.push({ kind: 'search', id: `s-${u._id}`, user: u });
    });
  }

  const handleCreateChat = async (userId) => {
    try {
      const result = await dispatch(createChatAsync(userId));
      if (result.type === 'chat/createChat/fulfilled') {
        navigation.navigate('Chat', {
          chatId: result.payload._id,
          otherUser: result.payload.participants?.find((p) => (p._id || p.id) === userId) || null,
        });
      } else if (result.type === 'chat/createChat/rejected') {
        Alert.alert('Error', 'Failed to create chat: ' + (result.payload || 'Unknown error'));
      }
    } catch (error) {
      Alert.alert('Error', 'An error occurred: ' + error.message);
    }
  };

  const handleCall = (targetUser, callType = 'audio') => {
    Alert.alert(
      `${callType === 'video' ? 'Video' : 'Voice'} Call`,
      `Call ${targetUser.fullName}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Call',
          onPress: async () => {
            const peerId = targetUser._id || targetUser.id;
            const result = await dispatch(initiateCallAsync({ userId: peerId, callType }));
            if (initiateCallAsync.fulfilled.match(result)) {
              const call = result.payload;
              socket?.initiateCall({ userId: peerId, callType, callId: call._id });
              navigation.navigate('Call', {
                callId: call._id,
                peerId,
                peerName: targetUser.fullName,
                peerAvatar: targetUser.profilePicture,
                callType,
                isCaller: true,
              });
            } else {
              Alert.alert('Error', result.payload || 'Could not start the call');
            }
          },
        },
      ]
    );
  };

  const inviteContact = (contact) => {
    Share.share({
      message: `Message me on Vymera: https://vymera.app/#download`,
    }).catch(() => {});
  };

  const renderUserItem = ({ item }) => {
    if (item.kind === 'header') {
      return <Text style={styles.sectionTitle}>{item.title}</Text>;
    }
    if (item.kind === 'search') {
      const person = item.user;
      return (
        <TouchableOpacity style={styles.userItem} onPress={() => handleCreateChat(person._id)}>
          <View style={styles.avatar}>
            {person.profilePicture ? (
              <Image source={{ uri: toAbsoluteUrl(person.profilePicture) }} style={styles.avatarImage} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>{person.fullName?.charAt(0) || 'U'}</Text>
              </View>
            )}
          </View>
          <View style={styles.userInfo}>
            <Text style={styles.username}>{person.fullName || person.username}</Text>
            <Text style={styles.alphaId}>Vymera user</Text>
          </View>
          <Icon name="chatbubble-outline" size={22} color="#00A66B" />
        </TouchableOpacity>
      );
    }
    const contact = item.contact;
    const person = item.user;
    const onVymeraUser = !!person;
    const dp = person?.profilePicture ? toAbsoluteUrl(person.profilePicture) : null;
    return (
      <TouchableOpacity
        style={styles.userItem}
        onPress={() => (onVymeraUser ? handleCreateChat(person._id) : inviteContact(contact))}
      >
        <View style={styles.avatar}>
          {dp ? (
            <Image source={{ uri: dp }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarText}>{(contact.name || 'C').charAt(0)}</Text>
            </View>
          )}
        </View>
        <View style={styles.userInfo}>
          <Text style={styles.username}>{contact.name}</Text>
          <Text style={styles.alphaId}>{onVymeraUser ? 'On Vymera' : contact.number}</Text>
        </View>
        {onVymeraUser ? (
          <View style={styles.actionButtons}>
            <TouchableOpacity style={styles.actionButton} onPress={() => handleCreateChat(person._id)}>
              <Icon name="chatbubble-outline" size={22} color="#00A66B" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionButton} onPress={() => handleCall(person, 'audio')}>
              <Icon name="call-outline" size={22} color="#00A66B" />
            </TouchableOpacity>
          </View>
        ) : (
          <Text style={styles.inviteLabel}>Invite</Text>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Name or mobile number"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity 
            style={styles.clearButton}
            onPress={() => setSearchQuery('')}
          >
            <Icon name="close-circle" size={24} color="#999" />
          </TouchableOpacity>
        )}
      </View>

      {access !== 'granted' && access !== 'unknown' && (
        <View style={styles.allowBox}>
          <Text style={styles.allowTitle}>Allow contacts</Text>
          <Text style={styles.allowBody}>
            Vymera shows the people saved on this phone. Numbers are used only to see who is already on Vymera. Names stay on this phone.
          </Text>
          <TouchableOpacity
            style={styles.allowBtn}
            onPress={() => (access === 'never_ask_again' ? Linking.openSettings() : syncPhoneContacts())}
          >
            <Text style={styles.allowBtnText}>{access === 'never_ask_again' ? 'Open settings' : 'Allow'}</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
          data={access === 'granted' ? rows : []}
          renderItem={renderUserItem}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
              {(syncing || isLoading) && <ActivityIndicator style={{ marginVertical: 12 }} color="#00A66B" />}
              {!!error && <Text style={{ color: '#ff3b30', marginTop: 8 }}>{error}</Text>}
            </View>
          }
          ListEmptyComponent={
            !syncing && access === 'granted' ? (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyText}>
                  {q ? 'No contact matches that name or number.' : 'No contacts with a phone number were found on this phone.'}
                </Text>
              </View>
            ) : null
          }
        />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ececec',
  },
  searchInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 20,
    paddingHorizontal: 14,
    fontSize: 15,
    backgroundColor: '#f7f8fa',
  },
  searchButton: {
    width: 50,
    height: 50,
    borderRadius: 8,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ececec',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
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
  userInfo: {
    flex: 1,
  },
  username: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111',
  },
  alphaId: {
    fontSize: 14,
    color: '#666',
  },
  mobileNumber: {
    fontSize: 13,
    color: '#999',
    marginTop: 2,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#f4f6f6',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 6,
  },
  clearButton: {
    width: 50,
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    marginTop: 16,
    textAlign: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
    paddingHorizontal: 32,
  },
  errorText: {
    fontSize: 16,
    color: '#ff3b30',
    marginTop: 16,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 24,
    paddingHorizontal: 32,
    paddingVertical: 12,
    backgroundColor: '#00A66B',
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#667781',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
    backgroundColor: '#F0F2F5',
  },
  inviteLabel: { color: '#00A66B', fontWeight: '700', fontSize: 14, marginLeft: 8 },
  allowBox: { paddingHorizontal: 24, paddingVertical: 28, alignItems: 'center' },
  allowTitle: { fontSize: 18, fontWeight: '700', color: '#111' },
  allowBody: { fontSize: 14, color: '#667781', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  allowBtn: { marginTop: 16, backgroundColor: '#00A66B', borderRadius: 24, paddingHorizontal: 28, paddingVertical: 12 },
  allowBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});

export default SearchUsersScreen;
