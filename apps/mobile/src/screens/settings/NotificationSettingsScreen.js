import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity, Alert, Platform, NativeModules,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { setNotifPrefs } from '../../utils/sound';
import api from '../../services/api';

const PREFS = [
  { key: 'msg_sound', title: 'Message sound', sub: 'Play a tone when a message arrives', def: true },
  { key: 'msg_vibrate', title: 'Message vibration', sub: 'Vibrate on new messages', def: true },
  { key: 'msg_popup', title: 'Pop-up notifications', sub: 'Show a banner for new messages', def: true },
  { key: 'msg_preview', title: 'Show message text', sub: 'Off = lock screen shows only “New message” (recommended)', def: false },
  { key: 'msg_hide_sender', title: 'Hide sender name', sub: 'Lock screen shows “Vymera” instead of the contact name', def: false },
  { key: 'call_ringtone', title: 'Call ringtone', sub: 'Ring on incoming calls', def: true },
];

const syncPrivacyNative = (prefs) => {
  try {
    NativeModules.VymeraWake?.rememberNotifPrivacy?.(
      prefs.msg_preview === true,
      prefs.msg_hide_sender === true,
    );
  } catch (e) {}
};

const syncPrivacyServer = async (prefs) => {
  try {
    await api.put('/users/notif-prefs', {
      msg_preview: !!prefs.msg_preview,
      msg_hide_sender: !!prefs.msg_hide_sender,
      msg_popup: prefs.msg_popup !== false,
    });
  } catch (e) {}
};

const NotificationSettingsScreen = () => {
  const [prefs, setPrefs] = useState({});

  useEffect(() => {
    (async () => {
      const loaded = {};
      for (const p of PREFS) {
        const v = await AsyncStorage.getItem(`@notif_${p.key}`);
        loaded[p.key] = v === null ? p.def : v === 'true';
      }
      setPrefs(loaded);
      setNotifPrefs(loaded);
      syncPrivacyNative(loaded);
      syncPrivacyServer(loaded);
    })();
  }, []);

  const toggle = async (key, value) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    setNotifPrefs(next);
    await AsyncStorage.setItem(`@notif_${key}`, String(value));
    syncPrivacyNative(next);
    if (key === 'msg_preview' || key === 'msg_hide_sender' || key === 'msg_popup') {
      syncPrivacyServer(next);
    }
    if (Platform.OS === 'android' && (key === 'msg_popup' || key === 'msg_sound' || key === 'msg_vibrate')) {
      const popup = key === 'msg_popup' ? value : next.msg_popup !== false;
      await Notifications.setNotificationChannelAsync('vymera-messages-v2', {
        name: 'Messages',
        importance: popup ? Notifications.AndroidImportance.MAX : Notifications.AndroidImportance.LOW,
        sound: (key === 'msg_sound' ? value : next.msg_sound !== false) ? 'default' : null,
        vibrationPattern: (key === 'msg_vibrate' ? value : next.msg_vibrate !== false) ? [0, 250, 250, 250] : [0],
        showBadge: true,
        lockscreenVisibility: next.msg_preview
          ? Notifications.AndroidNotificationVisibility.PUBLIC
          : Notifications.AndroidNotificationVisibility.PRIVATE,
      }).catch(() => {});
    }
  };

  const enableSystem = async () => {
    const res = await Notifications.requestPermissionsAsync();
    if (res.status !== 'granted') {
      Alert.alert('Notifications', 'Allow notifications for Vymera in your phone settings so message and call alerts can appear.');
    } else {
      Alert.alert('Notifications', 'Notifications are on for this phone.');
    }
  };

  const askBattery = () => {
    try { NativeModules.VymeraWake?.requestBatteryExemption?.(); } catch (e) {}
  };

  const askFullScreen = () => {
    try { NativeModules.VymeraWake?.requestFullScreenIntent?.(); } catch (e) {
      Alert.alert('Calls', 'Allow full-screen alerts for Vymera in system settings so calls can ring over the lock screen.');
    }
  };

  const openOem = () => {
    try { NativeModules.VymeraWake?.openOemAutostartSettings?.(); } catch (e) {
      Alert.alert('Background', 'Open phone Settings → Apps → Vymera → Battery → Unrestricted / Autostart.');
    }
  };

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.section}>Privacy</Text>
      {PREFS.map((p) => (
        <View key={p.key} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{p.title}</Text>
            <Text style={styles.sub}>{p.sub}</Text>
          </View>
          <Switch
            value={!!prefs[p.key]}
            onValueChange={(v) => toggle(p.key, v)}
            trackColor={{ false: '#767577', true: '#00A66B' }}
          />
        </View>
      ))}

      <Text style={styles.section}>Closed-app delivery</Text>
      <TouchableOpacity style={styles.enable} onPress={enableSystem}>
        <Text style={styles.enableText}>Allow phone notifications</Text>
      </TouchableOpacity>
      <Text style={styles.brief}>
        System permission so message and call alerts can appear when Vymera is closed.
      </Text>
      <TouchableOpacity style={styles.secondary} onPress={askBattery}>
        <Text style={styles.secondaryText}>Disable battery optimization</Text>
      </TouchableOpacity>
      <Text style={styles.brief}>
        Stops Android from sleeping Vymera too aggressively, which can delay or drop alerts.
      </Text>
      <TouchableOpacity style={styles.secondary} onPress={askFullScreen}>
        <Text style={styles.secondaryText}>Allow full-screen call alerts</Text>
      </TouchableOpacity>
      <Text style={styles.brief}>
        Lets an incoming call open over the lock screen (like a normal phone call).
      </Text>
      <TouchableOpacity style={styles.secondary} onPress={openOem}>
        <Text style={styles.secondaryText}>OEM autostart / background settings</Text>
      </TouchableOpacity>
      <Text style={styles.brief}>
        On Xiaomi, Oppo, Vivo, Realme, Huawei and similar phones, open Autostart / App launch and allow Vymera to start in the background. Without this, closed-app rings and message alerts often fail even when notifications are on.
      </Text>
      <Text style={styles.note}>
        Privacy-first: lock screen shows only “New message” unless you turn on “Show message text”. Keep battery unrestricted and OEM autostart enabled for reliable delivery.
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  section: {
    marginTop: 20, marginHorizontal: 20, marginBottom: 4,
    fontSize: 13, fontWeight: '700', color: '#667781', textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    padding: 16, marginHorizontal: 16, marginTop: 12, borderRadius: 12,
  },
  title: { fontSize: 16, fontWeight: '600', color: '#000' },
  sub: { fontSize: 13, color: '#666', marginTop: 2 },
  brief: {
    fontSize: 12, color: '#8696A0', marginHorizontal: 20, marginTop: 6, marginBottom: 4, lineHeight: 17,
  },
  note: { fontSize: 13, color: '#999', margin: 20, textAlign: 'center', lineHeight: 18 },
  enable: {
    marginHorizontal: 16, marginTop: 12, backgroundColor: '#00A66B',
    borderRadius: 12, paddingVertical: 14, alignItems: 'center',
  },
  enableText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondary: {
    marginHorizontal: 16, marginTop: 10, backgroundColor: '#fff',
    borderRadius: 12, paddingVertical: 14, alignItems: 'center',
    borderWidth: 1, borderColor: '#E9EDEF',
  },
  secondaryText: { color: '#00A66B', fontWeight: '700', fontSize: 15 },
});

export default NotificationSettingsScreen;
