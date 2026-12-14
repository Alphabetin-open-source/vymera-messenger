import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
} from 'react-native';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/Ionicons';
import { getMembers, makeAdmin, removeAdmin, removeMember } from '../../services/groupService';

// Group members list. Unlike WhatsApp, phone numbers are never shown —
// only display names and usernames (server strips the rest).
const GroupMembersScreen = ({ route, navigation }) => {
  const { groupId } = route.params;
  const { user } = useSelector((state) => state.auth);
  const { groups } = useSelector((state) => state.group);
  const group = groups.find((g) => (g._id || g.id) === groupId);
  const myId = user?._id || user?.id;

  const [members, setMembers] = useState([]);
  const [admins, setAdmins] = useState(group?.admins || []);
  const [loading, setLoading] = useState(true);

  const isOwner = group?.owner === myId || group?.ownerId === myId;
  const iAmAdmin = isOwner || admins.includes(myId);

  const load = async () => {
    try {
      const res = await getMembers(groupId);
      const list = (res?.members || res?.membersNested || [])
        .map((m) => m?.user || m)
        .filter(Boolean)
        .map((u) => ({
          ...u,
          _id: u._id || u.id,
          fullName: u.fullName || u.name || u.username || 'User',
        }));
      setMembers(list);
      if (Array.isArray(res?.admins)) setAdmins(res.admins);
      else if (res?.group?.admins) setAdmins(res.group.admins);
    } catch (e) {
      Alert.alert('Error', 'Could not load members');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [groupId]);

  const onMemberPress = (member) => {
    const memberId = member._id || member.id;
    if (memberId === myId) return;

    const isMemberAdmin = admins.includes(memberId);
    const options = [];

    if (iAmAdmin) {
      options.push(
        isMemberAdmin
          ? { text: 'Dismiss as admin', onPress: () => doRemoveAdmin(memberId) }
          : { text: 'Make group admin', onPress: () => doMakeAdmin(memberId) }
      );
      options.push({
        text: 'Remove from group',
        style: 'destructive',
        onPress: () => doRemoveMember(memberId),
      });
    }
    options.push({
      text: 'View profile',
      onPress: () =>
        navigation.navigate('ContactProfile', {
          peerId: memberId,
          peerName: member.fullName,
          peerAvatar: member.profilePicture,
          peerUsername: member.username,
          peerAbout: member.bio,
        }),
    });
    options.push({ text: 'Cancel', style: 'cancel' });

    Alert.alert(member.fullName || 'Member', `@${member.username || ''}`, options);
  };

  const doMakeAdmin = async (memberId) => {
    try {
      await makeAdmin(groupId, memberId);
      setAdmins((a) => [...new Set([...a, memberId])]);
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.message || 'Could not make admin');
    }
  };

  const doRemoveAdmin = async (memberId) => {
    try {
      await removeAdmin(groupId, memberId);
      setAdmins((a) => a.filter((id) => id !== memberId));
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.message || 'Could not remove admin');
    }
  };

  const doRemoveMember = async (memberId) => {
    try {
      await removeMember(groupId, memberId);
      setMembers((m) => m.filter((x) => (x._id || x.id) !== memberId));
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.message || 'Could not remove member');
    }
  };

  const renderItem = ({ item }) => {
    const id = item._id || item.id;
    const memberIsAdmin = admins.includes(id);
    const memberIsOwner = id === (group?.owner || group?.ownerId);
    return (
      <TouchableOpacity style={styles.row} onPress={() => onMemberPress(item)}>
        {item.profilePicture ? (
          <Image source={{ uri: item.profilePicture }} style={styles.avatar} />
        ) : (
          <View style={styles.avatarPh}>
            <Text style={styles.avatarChar}>{item.fullName?.charAt(0) || 'U'}</Text>
          </View>
        )}
        <View style={styles.info}>
          <Text style={styles.name}>
            {item.fullName || 'User'}
            {id === myId ? ' (You)' : ''}
          </Text>
          <Text style={styles.username}>@{item.username || 'user'}</Text>
        </View>
        {memberIsOwner ? (
          <Text style={styles.badge}>Owner</Text>
        ) : memberIsAdmin ? (
          <Text style={styles.badge}>Group Admin</Text>
        ) : null}
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00A66B" />
      </View>
    );
  }

  return (
    <FlatList
      style={styles.container}
      data={members}
      keyExtractor={(m) => String(m._id || m.id)}
      renderItem={renderItem}
      ListHeaderComponent={
        <Text style={styles.count}>{members.length} members</Text>
      }
    />
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  count: { padding: 14, color: '#777', fontSize: 13 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarPh: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A66B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarChar: { color: '#fff', fontSize: 18, fontWeight: '700' },
  info: { flex: 1, marginLeft: 12 },
  name: { fontSize: 16, color: '#111', fontWeight: '600' },
  username: { fontSize: 13, color: '#888', marginTop: 1 },
  badge: {
    fontSize: 12,
    color: '#00A66B',
    borderWidth: 1,
    borderColor: '#00A66B',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
});

export default GroupMembersScreen;
