import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Image,
  Switch,
  Share,
  ActivityIndicator,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { updateGroupAsync, leaveGroupAsync, getGroupsAsync } from '../../redux/slices/groupSlice';
import Icon from 'react-native-vector-icons/Ionicons';
import {
  getMembers,
  addMember,
  removeMember,
  updatePermissions,
  deleteGroup,
  getGroupInvite,
  muteGroup,
  makeAdmin,
  removeAdmin,
} from '../../services/groupService';
import { loadVymeraContacts } from '../../utils/vymeraContacts';
import { searchByAlphaId } from '../../services/userService';
import { toAbsoluteUrl } from '../../utils/media';

const normalizeMembers = (raw) =>
  (raw || [])
    .map((m) => m?.user || m)
    .filter(Boolean)
    .map((u) => ({
      ...u,
      _id: u._id || u.id,
      id: u.id || u._id,
      fullName: u.fullName || u.name || u.username || 'User',
    }));

const GroupSettingsScreen = ({ route, navigation }) => {
  const { groupId } = route.params;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupPicture, setGroupPicture] = useState(null);

  const dispatch = useDispatch();
  const { groups } = useSelector((state) => state.group);
  const { user } = useSelector((state) => state.auth);
  const myId = user?._id || user?.id;

  const group = groups.find((g) => (g._id || g.id) === groupId);

  React.useEffect(() => {
    if (group) {
      setName(group.name || '');
      setDescription(group.description || '');
      setGroupPicture(group.groupPicture);
    }
  }, [group]);

  const [members, setMembers] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [ownerId, setOwnerId] = useState(null);
  const [newMemberId, setNewMemberId] = useState('');
  const [phoneContacts, setPhoneContacts] = useState([]);
  const [membersCanSend, setMembersCanSend] = useState(true);
  const [muted, setMuted] = useState(!!group?.isMuted);
  const [busyAction, setBusyAction] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(true);

  const refreshMembers = useCallback(async () => {
    try {
      const r = await getMembers(groupId);
      setMembers(normalizeMembers(r?.members || r?.membersNested));
      if (Array.isArray(r?.admins)) setAdmins(r.admins);
      if (r?.ownerId) setOwnerId(r.ownerId);
    } catch (e) {
      // Fall back to group.memberUsers from list payload
      if (group?.memberUsers?.length) {
        setMembers(normalizeMembers(group.memberUsers));
      }
    } finally {
      setLoadingMembers(false);
    }
  }, [groupId, group?.memberUsers]);

  React.useEffect(() => {
    setLoadingMembers(true);
    refreshMembers();
    loadVymeraContacts().then(setPhoneContacts).catch(() => setPhoneContacts([]));
    const perms = group?.permissions || {};
    setMembersCanSend(perms.whoCanSendMessages !== 'admins');
    setMuted(!!group?.isMuted);
    const adm = Array.isArray(group?.admins) ? group.admins : [];
    setAdmins(adm.map((a) => (typeof a === 'string' ? a : a?._id || a?.id)).filter(Boolean));
    setOwnerId(group?.ownerId || group?.owner || null);
  }, [groupId, group, refreshMembers]);

  const adminIds = admins.map(String);
  const isOwner = String(ownerId || '') === String(myId);
  const isAdmin = isOwner || adminIds.includes(String(myId));

  const displayName = (m) => {
    if (!m) return 'Member';
    if (String(m._id || m.id) === String(myId)) return `${m.fullName || 'You'} (you)`;
    return m.fullName || m.username || 'Member';
  };

  const handleUpdate = async () => {
    if (!name.trim()) {
      Alert.alert('Error', 'Please enter group name');
      return;
    }
    const result = await dispatch(updateGroupAsync({
      groupId,
      name: name.trim(),
      description,
      groupPicture,
    }));
    if (result.type === 'group/updateGroup/fulfilled') {
      Alert.alert('Success', 'Group updated');
    } else if (result.type === 'group/updateGroup/rejected') {
      Alert.alert('Error', result.payload || 'Could not update');
    }
  };

  const handleLeaveGroup = () => {
    Alert.alert('Leave group', 'Leave this group? You will stop receiving messages.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          const result = await dispatch(leaveGroupAsync(groupId));
          if (leaveGroupAsync.fulfilled.match(result)) {
            navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] });
          } else {
            Alert.alert('Error', result.payload || 'Could not leave the group');
          }
        },
      },
    ]);
  };

  const handleDeleteGroup = () => {
    Alert.alert(
      'Delete group',
      'This permanently deletes the group for everyone. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteGroup(groupId);
              await dispatch(getGroupsAsync());
              navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] });
            } catch (e) {
              Alert.alert('Error', 'Could not delete the group.');
            }
          },
        },
      ]
    );
  };

  const handleAddMember = async (directId) => {
    if (!isAdmin) {
      Alert.alert('Add member', 'Only group admins can add members.');
      return;
    }
    const q = typeof directId === 'string' && directId.length > 20 ? directId : newMemberId.trim();
    const forcedId = typeof directId === 'string' ? directId : '';
    if (!forcedId && !q) {
      Alert.alert('Add member', 'Enter a Vymera ID / mobile, or pick a contact below.');
      return;
    }
    setBusyAction(true);
    try {
      let uid = forcedId;
      if (!uid || uid.length < 8) {
        const res = await searchByAlphaId(q);
        const found = res?.user || res?.data?.user;
        if (!found) {
          Alert.alert('Not found', 'No user matches that Vymera ID or mobile.');
          return;
        }
        uid = found._id || found.id;
      }
      if (members.some((m) => String(m._id || m.id) === String(uid))) {
        Alert.alert('Already a member', 'That person is already in this group.');
        return;
      }
      await addMember(groupId, uid);
      setNewMemberId('');
      await refreshMembers();
      Alert.alert('Added', 'Member added to the group.');
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.message || e.message || 'Could not add that member.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemoveMember = (m) => {
    if (!isAdmin) return;
    const uid = m._id || m.id;
    if (String(uid) === String(ownerId)) {
      Alert.alert('Remove member', 'The group owner cannot be removed.');
      return;
    }
    Alert.alert('Remove member', `Remove ${displayName(m)} from the group?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeMember(groupId, uid);
            setMembers((ms) => ms.filter((x) => String(x._id || x.id) !== String(uid)));
          } catch (e) {
            Alert.alert('Error', e?.response?.data?.message || 'Could not remove the member.');
          }
        },
      },
    ]);
  };

  const toggleAdmin = (m) => {
    if (!isAdmin) return;
    const uid = m._id || m.id;
    if (String(uid) === String(ownerId)) {
      Alert.alert('Admin', 'The group owner is always an admin.');
      return;
    }
    const currently = adminIds.includes(String(uid));
    Alert.alert(
      currently ? 'Dismiss admin' : 'Make admin',
      currently
        ? `Remove admin rights from ${displayName(m)}?`
        : `Make ${displayName(m)} a group admin?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: currently ? 'Dismiss' : 'Make admin',
          onPress: async () => {
            try {
              if (currently) {
                await removeAdmin(groupId, uid);
                setAdmins((a) => a.filter((id) => String(id) !== String(uid)));
              } else {
                await makeAdmin(groupId, uid);
                setAdmins((a) => [...new Set([...a.map(String), String(uid)])]);
              }
            } catch (e) {
              Alert.alert('Error', e?.response?.data?.message || 'Could not update admin');
            }
          },
        },
      ]
    );
  };

  const toggleMembersCanSend = async (v) => {
    setMembersCanSend(v);
    try {
      await updatePermissions(groupId, { whoCanSendMessages: v ? 'all' : 'admins' });
    } catch (e) {
      setMembersCanSend(!v);
      Alert.alert('Error', 'Only group admins can change this.');
    }
  };

  const toggleMute = async (v) => {
    setMuted(v);
    try {
      await muteGroup(groupId, v, null);
    } catch (e) {
      setMuted(!v);
      Alert.alert('Error', 'Could not update notification setting.');
    }
  };

  const shareInviteLink = async () => {
    try {
      const res = await getGroupInvite(groupId);
      const url = res?.inviteUrl;
      if (!url) throw new Error('No link');
      await Share.share({
        message: `Join ${group?.name || 'our group'} on Vymera: ${url}`,
        url,
      });
    } catch (e) {
      Alert.alert('Invite link', e?.response?.data?.message || e.message || 'Could not create invite link');
    }
  };

  const addableContacts = phoneContacts.filter(
    (u) => !members.some((m) => String(m._id || m.id) === String(u._id || u.id))
  );

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.content}>
        <View style={styles.header}>
          <View style={styles.avatar}>
            {groupPicture ? (
              <Image source={{ uri: toAbsoluteUrl(groupPicture) }} style={styles.avatarImage} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>{name?.charAt(0) || 'G'}</Text>
              </View>
            )}
          </View>
          <Text style={styles.groupName}>{group?.name || name}</Text>
          <Text style={styles.memberCount}>
            {members.length || group?.members?.length || 0} members
          </Text>
          <TouchableOpacity style={styles.inviteBtn} onPress={shareInviteLink}>
            <Icon name="link-outline" size={18} color="#fff" />
            <Text style={styles.inviteBtnText}>Share invite link</Text>
          </TouchableOpacity>
        </View>

        {isAdmin && (
          <>
            <Text style={styles.sectionTitle}>Group info</Text>
            <Text style={styles.label}>Group name</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Enter group name"
              autoCapitalize="words"
            />
            <Text style={styles.label}>Description</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={description}
              onChangeText={setDescription}
              placeholder="Write something about this group"
              multiline
              numberOfLines={3}
            />
            <TouchableOpacity style={styles.button} onPress={handleUpdate}>
              <Text style={styles.buttonText}>Save group info</Text>
            </TouchableOpacity>
          </>
        )}

        <Text style={styles.sectionTitle}>Members ({members.length})</Text>
        {loadingMembers ? (
          <ActivityIndicator color="#00A66B" style={{ marginVertical: 12 }} />
        ) : (
          members.map((m) => {
            const uid = String(m._id || m.id);
            const isSelf = uid === String(myId);
            const memberIsAdmin = adminIds.includes(uid) || uid === String(ownerId);
            const memberIsOwner = uid === String(ownerId);
            return (
              <View key={uid} style={styles.memberRow}>
                <View style={styles.memberAvatar}>
                  {m.profilePicture ? (
                    <Image source={{ uri: toAbsoluteUrl(m.profilePicture) }} style={styles.memberAvatarImg} />
                  ) : (
                    <Text style={{ color: '#fff', fontWeight: '700' }}>
                      {(m.fullName || 'U').charAt(0).toUpperCase()}
                    </Text>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.memberName} numberOfLines={1}>{displayName(m)}</Text>
                  <Text style={styles.memberMeta} numberOfLines={1}>
                    {memberIsOwner ? 'Owner' : memberIsAdmin ? 'Admin' : 'Member'}
                    {m.username ? ` · @${m.username}` : ''}
                  </Text>
                </View>
                {isAdmin && !isSelf && (
                  <View style={styles.memberActions}>
                    {!memberIsOwner && (
                      <TouchableOpacity onPress={() => toggleAdmin(m)} hitSlop={8} style={{ marginRight: 10 }}>
                        <Icon
                          name={memberIsAdmin ? 'shield-checkmark' : 'shield-outline'}
                          size={22}
                          color="#00A66B"
                        />
                      </TouchableOpacity>
                    )}
                    {!memberIsOwner && (
                      <TouchableOpacity onPress={() => handleRemoveMember(m)} hitSlop={8}>
                        <Icon name="remove-circle-outline" size={22} color="#FF3B30" />
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}

        {isAdmin && (
          <>
            <Text style={styles.sectionTitle}>Add members</Text>
            <Text style={styles.hint}>Search by Vymera ID / mobile, or tap a contact.</Text>
            <View style={styles.addRow}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0, height: 44 }]}
                value={newMemberId}
                onChangeText={setNewMemberId}
                placeholder="Vymera ID or mobile number"
                autoCapitalize="none"
              />
              <TouchableOpacity style={styles.addBtn} onPress={() => handleAddMember()} disabled={busyAction}>
                {busyAction
                  ? <ActivityIndicator color="#fff" />
                  : <Icon name="person-add" size={22} color="#fff" />}
              </TouchableOpacity>
            </View>
            {addableContacts.length > 0 && (
              <ScrollView style={{ maxHeight: 200, marginBottom: 8 }} nestedScrollEnabled>
                {addableContacts.map((u) => (
                  <TouchableOpacity
                    key={u._id || u.id}
                    style={styles.memberRow}
                    onPress={() => handleAddMember(u._id || u.id)}
                  >
                    <Icon name="person-add-outline" size={20} color="#00A66B" />
                    <Text style={[styles.memberName, { marginLeft: 8 }]} numberOfLines={1}>
                      {u.contactName || u.fullName || u.username || 'Contact'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.memberName}>Members can send messages</Text>
                <Text style={styles.toggleSub}>Off = only admins can post</Text>
              </View>
              <Switch value={membersCanSend} onValueChange={toggleMembersCanSend} />
            </View>
          </>
        )}

        {!isAdmin && (
          <Text style={styles.hint}>Only group admins can add or remove members.</Text>
        )}

        <Text style={styles.sectionTitle}>Settings</Text>

        <View style={styles.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.memberName}>Mute notifications</Text>
            <Text style={styles.toggleSub}>Stop alerts from this group</Text>
          </View>
          <Switch value={muted} onValueChange={toggleMute} />
        </View>

        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => navigation.navigate('GroupMembers', { groupId })}
        >
          <Icon name="people-outline" size={24} color="#00A66B" />
          <Text style={styles.actionText}>All members</Text>
          <Icon name="chevron-forward" size={20} color="#ccc" />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, styles.dangerButton]}
          onPress={handleLeaveGroup}
        >
          <Icon name="exit-outline" size={24} color="#FF3B30" />
          <Text style={[styles.actionText, styles.dangerText]}>Leave group</Text>
        </TouchableOpacity>

        {isOwner && (
          <TouchableOpacity
            style={[styles.actionButton, styles.dangerButton]}
            onPress={handleDeleteGroup}
          >
            <Icon name="trash-outline" size={24} color="#FF3B30" />
            <Text style={[styles.actionText, styles.dangerText]}>Delete group</Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24 },
  header: { alignItems: 'center', marginBottom: 28 },
  avatar: { width: 100, height: 100, borderRadius: 50, marginBottom: 16, overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarPlaceholder: {
    width: '100%', height: '100%', backgroundColor: '#00A66B',
    justifyContent: 'center', alignItems: 'center',
  },
  avatarText: { color: '#fff', fontSize: 40, fontWeight: 'bold' },
  groupName: { fontSize: 24, fontWeight: 'bold', color: '#000', marginBottom: 4 },
  memberCount: { color: '#667781', fontSize: 14 },
  inviteBtn: {
    marginTop: 12, flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#00A66B', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10,
  },
  inviteBtnText: { color: '#fff', fontWeight: '700', marginLeft: 6 },
  sectionTitle: {
    fontSize: 13, fontWeight: '700', color: '#667781', marginTop: 20, marginBottom: 10,
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  label: { fontSize: 13, color: '#54656F', marginBottom: 6 },
  hint: { fontSize: 13, color: '#8696A0', marginBottom: 10 },
  input: {
    borderWidth: 1, borderColor: '#E9EDEF', borderRadius: 10, paddingHorizontal: 12,
    paddingVertical: 10, fontSize: 15, color: '#111', marginBottom: 12, backgroundColor: '#F0F2F5',
  },
  textArea: { minHeight: 80, textAlignVertical: 'top' },
  button: {
    backgroundColor: '#00A66B', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginBottom: 8,
  },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  addRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 },
  addBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: '#00A66B',
    alignItems: 'center', justifyContent: 'center', marginLeft: 8,
  },
  memberRow: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E9EDEF',
  },
  memberAvatar: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: '#00A66B',
    alignItems: 'center', justifyContent: 'center', marginRight: 10, overflow: 'hidden',
  },
  memberAvatarImg: { width: 40, height: 40 },
  memberName: { fontSize: 15, color: '#111', fontWeight: '600' },
  memberMeta: { fontSize: 12, color: '#8696A0', marginTop: 2 },
  memberActions: { flexDirection: 'row', alignItems: 'center' },
  toggleRow: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E9EDEF',
  },
  toggleSub: { fontSize: 12, color: '#8696A0', marginTop: 2 },
  actionButton: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E9EDEF',
  },
  actionText: { flex: 1, marginLeft: 12, fontSize: 16, color: '#111' },
  dangerButton: {},
  dangerText: { color: '#FF3B30' },
});

export default GroupSettingsScreen;
