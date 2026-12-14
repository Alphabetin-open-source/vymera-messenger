import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, FlatList,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/Ionicons';
import { getDevices, removeDevice } from '../../services/userService';
import deviceService from '../../services/deviceService';
import { useSocket } from '../../context/SocketContext';

// Trusted devices — every install registers itself; here the user can
// see which devices are signed in and remove any they don't trust.
const SecuritySettingsScreen = () => {
  const [devices, setDevices] = useState([]);
  const [myDeviceId, setMyDeviceId] = useState(null);
  const [loading, setLoading] = useState(true);
  const { socket: socketInstance } = useSocket() || {};

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, id] = await Promise.all([getDevices(), deviceService.getDeviceId()]);
      setMyDeviceId(id);
      setDevices(res?.devices || []);
    } catch (e) {
      console.error('Load devices failed:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]));

  useEffect(() => {
    if (!socketInstance) return undefined;
    const onChanged = () => { load(); };
    socketInstance.on('devices-changed', onChanged);
    return () => socketInstance.off('devices-changed', onChanged);
  }, [socketInstance, load]);

  const handleRemove = (item) => {
    Alert.alert('Remove device', `Sign out "${item.deviceName || item.deviceModel}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: async () => {
          try {
            await removeDevice(item.deviceId);
            setDevices((d) => d.filter((x) => x.deviceId !== item.deviceId));
          } catch (e) {
            Alert.alert('Error', 'Could not remove the device.');
          }
        },
      },
    ]);
  };

  const iconFor = (platform) =>
    platform === 'ios'
      ? 'logo-apple'
      : platform === 'android'
        ? 'logo-android'
        : platform === 'web'
          ? 'laptop-outline'
          : 'phone-portrait-outline';

  return (
    <ScrollView style={styles.container}>
      <View style={styles.headerBox}>
        <Icon name="shield-checkmark" size={40} color="#34C759" />
        <Text style={styles.headerTitle}>Your devices</Text>
        <Text style={styles.headerSub}>
          Devices listed below are signed in to your Vymera account. Remove any device you don't recognize.
        </Text>
      </View>

      {devices.map((d) => {
        const isThis = d.deviceId === myDeviceId;
        return (
          <View key={d.deviceId || d.id} style={styles.deviceRow}>
            <Icon name={iconFor(d.platform)} size={28} color="#00A66B" />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.deviceName}>
                {d.deviceName || d.deviceModel || 'Unknown device'}
                {isThis ? '  (this device)' : ''}
              </Text>
              <Text style={styles.deviceMeta}>
                {d.platform || 'android'} • Last active {d.lastActive ? new Date(d.lastActive).toLocaleDateString() : 'recently'}
              </Text>
            </View>
            {!isThis && (
              <TouchableOpacity onPress={() => handleRemove(d)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Icon name="trash-outline" size={20} color="#FF3B30" />
              </TouchableOpacity>
            )}
          </View>
        );
      })}

      {!loading && devices.length === 0 && (
        <Text style={styles.empty}>No devices found.</Text>
      )}

      <View style={styles.tipBox}>
        <Icon name="lock-closed" size={18} color="#00A66B" />
        <Text style={styles.tipText}>
          Remove a device you do not recognize. That device is signed out of your account. Chat text is encrypted on your phone before send; Vault documents stay encrypted only on this device.
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  headerBox: { alignItems: 'center', padding: 24, backgroundColor: '#fff', marginBottom: 8 },
  headerTitle: { fontSize: 18, fontWeight: '700', marginTop: 8 },
  headerSub: { fontSize: 13, color: '#666', textAlign: 'center', marginTop: 6, lineHeight: 18 },
  deviceRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    padding: 14, marginHorizontal: 16, marginTop: 10, borderRadius: 12,
  },
  deviceName: { fontSize: 15, fontWeight: '600', color: '#000' },
  deviceMeta: { fontSize: 12, color: '#888', marginTop: 2 },
  empty: { textAlign: 'center', color: '#999', marginTop: 40 },
  tipBox: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#EAF4FF',
    margin: 16, padding: 14, borderRadius: 12,
  },
  tipText: { flex: 1, fontSize: 13, color: '#33608a', marginLeft: 10, lineHeight: 18 },
});

export default SecuritySettingsScreen;
