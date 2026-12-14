import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Switch, Alert,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { updatePrivacySettings } from '../../services/userService';
import { updateUser } from '../../redux/slices/authSlice';

const OPTIONS = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'contacts', label: 'My Contacts' },
  { key: 'nobody', label: 'Nobody' },
];

const PrivacySettingsScreen = ({ navigation }) => {
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const privacy = user?.privacySettings || user?.privacy || {};

  const [lastSeen, setLastSeen] = useState(user?.lastSeenPrivacy || privacy.lastSeen || 'everyone');
  const [profilePhoto, setProfilePhoto] = useState(user?.profilePhotoPrivacy || privacy.profilePhoto || 'everyone');
  const [about, setAbout] = useState(user?.statusMessagePrivacy || privacy.statusMessage || 'everyone');
  const [readReceipts, setReadReceipts] = useState(user?.readReceipts !== 0 && user?.readReceipts !== false && privacy.readReceipts !== false);

  useEffect(() => {
    AsyncStorage.getItem('@read_receipts').then((v) => {
      if (v === 'false') setReadReceipts(false);
      if (v === 'true') setReadReceipts(true);
    }).catch(() => {});
  }, []);

  const save = async (patch) => {
    const merged = {
      lastSeen,
      profilePhoto,
      statusMessage: about,
      readReceipts,
      ...patch,
    };
    try {
      const res = await updatePrivacySettings(merged);
      if (res?.user) dispatch(updateUser(res.user));
      if (patch.readReceipts !== undefined) {
        AsyncStorage.setItem('@read_receipts', String(!!patch.readReceipts)).catch(() => {});
      }
    } catch (e) {
      Alert.alert('Privacy', 'Could not save privacy settings. Check your connection and try again.');
    }
  };

  const pickerRow = (title, subtitle, value, setter, patchKey) => (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSub}>{subtitle}</Text>
      </View>
      <View style={styles.chips}>
        {OPTIONS.map((o) => (
          <TouchableOpacity
            key={o.key}
            style={[styles.chip, value === o.key && styles.chipActive]}
            onPress={() => { setter(o.key); save({ [patchKey]: o.key }); }}
          >
            <Text style={[styles.chipText, value === o.key && styles.chipTextActive]}>
              {o.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  return (
    <ScrollView style={styles.container}>
      {pickerRow('Last seen', 'Who can see when you were last online', lastSeen, setLastSeen, 'lastSeen')}
      {pickerRow('Profile photo', 'Who can see your profile photo', profilePhoto, setProfilePhoto, 'profilePhoto')}
      {pickerRow('About', 'Who can see your about text', about, setAbout, 'statusMessage')}

      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowTitle}>Read Receipts</Text>
          <Text style={styles.rowSub}>Show blue ticks when you read messages</Text>
        </View>
        <Switch
          value={readReceipts}
          onValueChange={(v) => {
            setReadReceipts(v);
            save({ readReceipts: v });
          }}
          trackColor={{ false: '#767577', true: '#00A66B' }}
        />
      </View>

      <TouchableOpacity
        style={styles.blockedRow}
        onPress={() => navigation.navigate('BlockedUsers')}
      >
        <Icon name="ban-outline" size={22} color="#FF3B30" />
        <Text style={styles.blockedText}>Blocked Users</Text>
        <Icon name="chevron-forward" size={18} color="#ccc" />
      </TouchableOpacity>

      <Text style={styles.note}>
        Your privacy matters. These settings control what other Vymera users can see about you.
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  row: {
    backgroundColor: '#fff', padding: 16, marginHorizontal: 16,
    marginTop: 12, borderRadius: 12,
  },
  rowTitle: { fontSize: 16, fontWeight: '600', color: '#000' },
  rowSub: { fontSize: 13, color: '#666', marginTop: 2 },
  chips: { flexDirection: 'row', marginTop: 10 },
  chip: {
    paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16,
    borderWidth: 1, borderColor: '#ddd', marginRight: 8,
  },
  chipActive: { backgroundColor: '#00A66B', borderColor: '#00A66B' },
  chipText: { fontSize: 12, color: '#666' },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  blockedRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    padding: 16, marginHorizontal: 16, marginTop: 12, borderRadius: 12,
  },
  blockedText: { flex: 1, fontSize: 16, color: '#000', marginLeft: 12 },
  note: {
    fontSize: 13, color: '#999', margin: 20, lineHeight: 18, textAlign: 'center',
  },
});

export default PrivacySettingsScreen;
