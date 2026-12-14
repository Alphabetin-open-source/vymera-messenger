import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/Ionicons';
import { getBlockedUsers, unblockUser } from '../../services/userService';

const BlockedUsersScreen = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getBlockedUsers();
      setUsers(res.blockedUsers || []);
    } catch (e) {
      Alert.alert('Blocked users', 'Could not load the list.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const unblock = (person) => {
    Alert.alert('Unblock', `Unblock ${person.fullName || 'this user'}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unblock',
        onPress: async () => {
          try {
            await unblockUser(person._id || person.id);
            setUsers((list) => list.filter((u) => (u._id || u.id) !== (person._id || person.id)));
          } catch (e) {
            Alert.alert('Blocked users', 'Could not unblock this user.');
          }
        },
      },
    ]);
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
      style={styles.list}
      data={users}
      keyExtractor={(item) => item._id || item.id}
      ListEmptyComponent={<Text style={styles.empty}>You have not blocked anyone.</Text>}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(item.fullName || 'U').charAt(0)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{item.fullName || 'User'}</Text>
            <Text style={styles.sub}>@{item.username || item.alphaId || 'user'}</Text>
          </View>
          <TouchableOpacity onPress={() => unblock(item)}>
            <Icon name="close-circle-outline" size={26} color="#FF3B30" />
          </TouchableOpacity>
        </View>
      )}
    />
  );
};

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', color: '#667781', marginTop: 40, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#E8F8F0', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { color: '#00A66B', fontWeight: '700', fontSize: 18 },
  name: { fontSize: 16, color: '#111' },
  sub: { fontSize: 13, color: '#667781', marginTop: 2 },
});

export default BlockedUsersScreen;
