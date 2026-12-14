import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  PermissionsAndroid,
  Platform,
  Alert,
  TextInput,
  ActivityIndicator,
  Linking,
  AppState,
  NativeModules,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { store } from '../../redux/store';
import { restoreBackup } from '../../redux/slices/chatSlice';
import { restoreLocal } from '../../redux/slices/groupSlice';
import { decryptBackup, loadRemoteBackup } from '../../utils/chatBackup';
import { requestContactsAccess } from '../../utils/deviceContacts';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';

// WhatsApp-style onboarding permissions — asked once, right after OTP,
// instead of racing the splash screen. Each row explains *why* the app
// needs the permission (Play Store policy requires context, not surprises).
const PERMISSIONS = [
  {
    key: 'notifications',
    icon: 'notifications',
    title: 'Notifications',
    desc: 'Message and call alerts, even when the app is closed',
    perms: ['android.permission.POST_NOTIFICATIONS'],
    sdk: 33,
  },
  {
    key: 'contacts',
    icon: 'people',
    title: 'Contacts',
    desc: 'Find friends who are already on Vymera',
    perms: ['android.permission.READ_CONTACTS'],
  },
  {
    key: 'camera',
    icon: 'camera',
    title: 'Camera',
    desc: 'Video calls, QR scanning and photos',
    perms: ['android.permission.CAMERA'],
  },
  {
    key: 'mic',
    icon: 'mic',
    title: 'Microphone',
    desc: 'Voice and video calls, voice messages',
    perms: ['android.permission.RECORD_AUDIO'],
  },
  {
    key: 'media',
    icon: 'images',
    title: 'Photos & media',
    desc: 'Send photos, videos and files from your gallery',
    perms: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_EXTERNAL_STORAGE',
    ],
  },
];

const STEPS = [
  {
    key: 'notifications',
    perm: 'notifications',
    icon: 'notifications',
    title: 'Turn on notifications',
    body: 'Messages and calls need to reach you when the screen is locked or Vymera is closed.',
  },
  {
    key: 'contacts',
    perm: 'contacts',
    icon: 'people',
    title: 'Find friends on Vymera',
    body: 'Your contacts stay on this phone. Vymera uses them only to show who is already here.',
  },
  {
    key: 'calls',
    icon: 'call',
    title: 'Calls when the screen is off',
    body: 'Allow Vymera to keep working in the background so the next call can ring like the first one.',
  },
];

const PermissionsScreen = ({ navigation, route }) => {
  const { needsProfile = false } = route.params || {};
  const insets = useSafeAreaInsets();
  const [granted, setGranted] = useState({});
  const [blocked, setBlocked] = useState({});
  const [asking, setAsking] = useState(null);
  const [step, setStep] = useState(0);

  React.useEffect(() => {
    const refresh = async () => {
      if (Platform.OS !== 'android') return;
      const next = {};
      for (const p of PERMISSIONS) {
        const valid = p.perms.filter((x) => {
          if (x.includes('READ_MEDIA')) return Platform.Version >= 33;
          if (x.includes('POST_NOTIFICATIONS')) return Platform.Version >= 33;
          if (x === 'android.permission.READ_EXTERNAL_STORAGE') return Platform.Version < 33;
          return true;
        });
        if (!valid.length) {
          next[p.key] = true;
          continue;
        }
        const checks = await Promise.all(valid.map((x) => PermissionsAndroid.check(x).catch(() => false)));
        next[p.key] = checks.every(Boolean);
      }
      setGranted((g) => ({ ...g, ...next }));
      setBlocked((b) => {
        const copy = { ...b };
        for (const p of PERMISSIONS) {
          if (next[p.key]) delete copy[p.key];
        }
        return copy;
      });
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, []);

  const ask = async (p) => {
    if (Platform.OS !== 'android') {
      setGranted((g) => ({ ...g, [p.key]: true }));
      return;
    }
    setAsking(p.key);
    try {
      const perms = (p.sdk && Platform.Version < p.sdk)
        ? p.perms.filter((x) => !x.includes('POST_NOTIFICATIONS') && !x.includes('READ_MEDIA'))
        : p.perms;
      // Skip permissions that don't exist on this Android version.
      const valid = perms.filter((x) => {
        if (x.includes('READ_MEDIA')) return Platform.Version >= 33;
        if (x.includes('POST_NOTIFICATIONS')) return Platform.Version >= 33;
        if (x === 'android.permission.READ_EXTERNAL_STORAGE') return Platform.Version < 33;
        return true;
      });
      if (valid.length === 0) {
        setGranted((g) => ({ ...g, [p.key]: true }));
        return;
      }
      let ok = true;
      let wasBlocked = false;
      for (const x of valid) {
        const res = x === 'android.permission.READ_CONTACTS'
          ? await requestContactsAccess()
          : await PermissionsAndroid.request(x);
        const grantedNow = res === 'granted' || res === PermissionsAndroid.RESULTS.GRANTED;
        if (!grantedNow) ok = false;
        if (res === 'never_ask_again' || res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) wasBlocked = true;
      }
      setGranted((g) => ({ ...g, [p.key]: ok }));
      // WhatsApp-style: never_ask_again can only be fixed in system
      // settings — flag it so the UI offers "Open Settings" instead of
      // silently re-prompting a dialog Android will never show again.
      setBlocked((b) => ({ ...b, [p.key]: wasBlocked && !ok }));
    } catch (e) {
      console.warn('Permission request failed:', p.key, e);
    } finally {
      setAsking(null);
    }
  };

  const [restoreBox, setRestoreBox] = useState(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoring, setRestoring] = useState(false);

  const finish = () => {
    if (needsProfile) {
      navigation.replace('Register');
    } else {
      navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
    }
  };

  const applyRestore = async (data) => {
    store.dispatch(restoreBackup(data));
    if (data.groups || data.groupMessages) {
      store.dispatch(restoreLocal({ groups: data.groups, messages: data.groupMessages }));
    }
    await AsyncStorage.setItem('@cache_chats', JSON.stringify((data.chats || []).slice(0, 40))).catch(() => {});
    finish();
  };

  const offerRestore = (envelope, data) => {
    const when = envelope.createdAt ? new Date(envelope.createdAt).toLocaleString() : 'Google Drive';
    Alert.alert(
      'Restore chat history',
      `A backup from ${when} was found. Restore your chats and media on this phone?`,
      [
        { text: 'Skip', style: 'cancel', onPress: finish },
        { text: 'Restore', onPress: () => applyRestore(data) },
      ]
    );
  };

  const done = async () => {
    try {
      const envelope = await loadRemoteBackup();
      if (!envelope?.c) {
        finish();
        return;
      }
      const data = await decryptBackup(envelope);
      if (data?.chats) {
        offerRestore(envelope, data);
        return;
      }
      if (data?.needsPassword) {
        setRestoreBox(envelope);
        return;
      }
    } catch (e) {}
    finish();
  };

  const unlockRestore = async () => {
    if (!restoreBox) return;
    setRestoring(true);
    try {
      const data = await decryptBackup(restoreBox, restorePassword);
      if (data?.badPassword) {
        Alert.alert('Password', 'That password does not open this backup.');
        return;
      }
      if (data?.chats) {
        await applyRestore(data);
        return;
      }
      Alert.alert('Restore', 'Could not open this backup.');
    } finally {
      setRestoring(false);
    }
  };

  const current = STEPS[step] || STEPS[0];

  const nextStep = async () => {
    const item = current.perm ? PERMISSIONS.find((p) => p.key === current.perm) : null;
    if (item && !granted[item.key] && !blocked[item.key]) await ask(item);
    if (current.key === 'calls') {
      // Android 14+ gates full-screen call UI behind a special grant;
      // battery exemption keeps the ring alive when the screen is off.
      try { NativeModules.VymeraWake?.requestFullScreenIntent?.(); } catch (e) {}
      try { NativeModules.VymeraWake?.requestBatteryExemption?.(); } catch (e) {}
    }
    if (step >= STEPS.length - 1) {
      done();
      return;
    }
    setStep(step + 1);
  };

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 16) }]}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.stepCount}>{step + 1} of {STEPS.length}</Text>
        <View style={styles.iconWrapLarge}>
          <Icon name={current.icon} size={36} color="#00A66B" />
        </View>
        <Text style={styles.title}>{current.title}</Text>
        <Text style={styles.subtitle}>{current.body}</Text>
        {current.perm && blocked[current.perm] && !granted[current.perm] && (
          <Text style={styles.blockedHint}>
            This permission was turned off. Enable it in Settings to continue.
          </Text>
        )}
      </ScrollView>

      {restoreBox && (
        <View style={styles.restoreBox}>
          <Text style={styles.rowTitle}>Enter backup password</Text>
          <Text style={styles.rowDesc}>This backup was locked on another phone.</Text>
          <TextInput
            style={styles.passwordInput}
            value={restorePassword}
            onChangeText={setRestorePassword}
            placeholder="Password"
            placeholderTextColor="#8696A0"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TouchableOpacity style={styles.primaryBtn} onPress={unlockRestore} disabled={restoring}>
            {restoring ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Restore</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.continueBtn} onPress={finish}>
            <Text style={styles.continueText}>Skip</Text>
          </TouchableOpacity>
        </View>
      )}

      {!restoreBox && <View style={styles.footer}>
        {(() => {
          const permItem = current.perm ? PERMISSIONS.find((p) => p.key === current.perm) : null;
          const needsSettings = !!(permItem && blocked[permItem.key] && !granted[permItem.key]);
          if (needsSettings) {
            return (
              <>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => Linking.openSettings()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.primaryText}>Open Settings</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.continueBtn}
                  onPress={() => (step >= STEPS.length - 1 ? done() : setStep(step + 1))}
                  activeOpacity={0.8}
                >
                  <Text style={styles.continueText}>Not now</Text>
                </TouchableOpacity>
              </>
            );
          }
          const wantsAllow = !!(permItem && !granted[permItem.key]);
          return (
            <>
              <TouchableOpacity style={styles.primaryBtn} onPress={nextStep} disabled={!!asking}>
                {asking ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.primaryText}>{wantsAllow ? 'Allow' : 'Continue'}</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.continueBtn}
                onPress={() => (step >= STEPS.length - 1 ? done() : setStep(step + 1))}
                activeOpacity={0.8}
              >
                <Text style={styles.continueText}>Not now</Text>
              </TouchableOpacity>
            </>
          );
        })()}
      </View>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 16 },
  stepCount: { textAlign: 'center', color: '#8696A0', fontSize: 13, marginBottom: 18 },
  iconWrapLarge: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#E8F8F0',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 20,
  },
  title: { fontSize: 24, fontWeight: '700', color: '#111', textAlign: 'center' },
  subtitle: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 28,
    lineHeight: 20,
  },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  iconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#E8F8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  iconDone: { backgroundColor: '#00A66B' },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 16, fontWeight: '600', color: '#111' },
  rowDesc: { fontSize: 13, color: '#777', marginTop: 2 },
  allowBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#E8F8F0',
  },
  allowText: { color: '#00A66B', fontWeight: '600', fontSize: 14 },
  restoreBox: { paddingHorizontal: 20, paddingTop: 8 },
  passwordInput: {
    borderWidth: 1,
    borderColor: '#e5e5e5',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    marginTop: 10,
    marginBottom: 12,
    color: '#111',
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    backgroundColor: '#fff',
  },
  primaryBtn: {
    backgroundColor: '#00A66B',
    borderRadius: 26,
    minHeight: 52,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  continueBtn: {
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#00A66B',
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  continueText: { color: '#00A66B', fontSize: 16, fontWeight: '700' },
  blockedHint: {
    fontSize: 13,
    color: '#B45309',
    textAlign: 'center',
    marginTop: -16,
    marginBottom: 20,
  },
});

export default PermissionsScreen;
