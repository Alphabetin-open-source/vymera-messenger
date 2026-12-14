import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator,
  NativeModules, TextInput, Switch,
} from 'react-native';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { chooseDriveFolder, getDriveFolder } from '../../utils/driveBackup';
import { clearBackupPassword, saveEncryptedBackup, setBackupPassword } from '../../utils/chatBackup';

const FREQUENCIES = [
  { id: 'off', label: 'Off' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const BackupScreen = () => {
  const { chats, messages } = useSelector((state) => state.chat);
  const { groups, messages: groupMessages } = useSelector((state) => state.group);
  const [busy, setBusy] = useState(false);
  const [lastBackup, setLastBackup] = useState(null);
  const [email, setEmail] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [frequency, setFrequency] = useState('off');
  const [network, setNetwork] = useState('wifi');
  const [includeVideos, setIncludeVideos] = useState(true);
  const [driveFolder, setDriveFolder] = useState('');
  const [locked, setLocked] = useState(false);
  const [sizeLabel, setSizeLabel] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  useEffect(() => {
    AsyncStorage.getItem('@backup_email').then((v) => { if (v) setEmail(v); }).catch(() => {});
    AsyncStorage.getItem('@backup_auto').then((v) => { if (v) setFrequency(v); }).catch(() => {});
    AsyncStorage.getItem('@backup_network').then((v) => { if (v) setNetwork(v); }).catch(() => {});
    AsyncStorage.getItem('@backup_videos').then((v) => { if (v === '0') setIncludeVideos(false); }).catch(() => {});
    AsyncStorage.getItem('@backup_last_ms').then((v) => {
      if (v) setLastBackup(new Date(Number(v)).toISOString());
    }).catch(() => {});
    AsyncStorage.getItem('@backup_locked').then((v) => setLocked(v === '1')).catch(() => {});
    AsyncStorage.getItem('@backup_last_bytes').then((v) => {
      if (v) setSizeLabel(formatSize(v));
    }).catch(() => {});
    NativeModules.GoogleAccount?.list?.()
      .then((list) => setAccounts(Array.isArray(list) ? list : []))
      .catch(() => setAccounts([]));
    getDriveFolder().then((uri) => { if (uri) setDriveFolder(uri); }).catch(() => {});
  }, []);

  const saveEmail = async (value) => {
    const next = String(value || '').trim();
    setEmail(next);
    if (next) await AsyncStorage.setItem('@backup_email', next);
  };

  const openSystemPicker = async () => {
    try {
      const chosen = await NativeModules.GoogleAccount?.choose?.();
      if (chosen) {
        await saveEmail(chosen);
        setAccounts((list) => (list.includes(chosen) ? list : [...list, chosen]));
        return chosen;
      }
    } catch (e) {}
    return null;
  };

  const chooseAccount = async () => {
    if (accounts.length) {
      return new Promise((resolve) => {
        Alert.alert('Google account', 'Back up to this account.', [
          ...accounts.map((name) => ({
            text: name,
            onPress: async () => { await saveEmail(name); resolve(name); },
          })),
          { text: 'Add account', onPress: async () => resolve(await openSystemPicker()) },
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        ]);
      });
    }
    return openSystemPicker();
  };

  const ensureDestination = async () => {
    let account = email;
    if (!account) {
      account = await chooseAccount();
      if (!account) return null;
    }
    let folder = driveFolder;
    if (!folder) {
      folder = await chooseDriveFolder();
      if (!folder) return null;
      setDriveFolder(folder);
    }
    return { account, folder };
  };

  const handleBackup = async () => {
    const dest = await ensureDestination();
    if (!dest) return;
    setBusy(true);
    try {
      const saved = await saveEncryptedBackup({
        chats,
        messages,
        groups,
        groupMessages,
        includeVideos,
        email: dest.account,
        toDrive: true,
      });
      setLastBackup(new Date(saved.at).toISOString());
      setSizeLabel(formatSize(saved.envelope.c.length));
      Alert.alert('Backup', 'Google Drive backup complete.');
    } catch (e) {
      Alert.alert('Backup', e.message || 'Could not finish the backup.');
    } finally {
      setBusy(false);
    }
  };

  const turnOnPassword = async () => {
    if (password.trim().length < 4) {
      Alert.alert('Password', 'Use at least 4 characters.');
      return;
    }
    if (password !== confirm) {
      Alert.alert('Password', 'The two passwords do not match.');
      return;
    }
    try {
      await setBackupPassword(password.trim());
      setLocked(true);
      setShowPassword(false);
      setPassword('');
      setConfirm('');
      Alert.alert('End-to-end encrypted backup', 'On. You will need this password to restore on a new phone.');
    } catch (e) {
      Alert.alert('Password', e.message || 'Could not save the password.');
    }
  };

  const turnOffPassword = () => {
    Alert.alert(
      'Turn off encrypted backup?',
      'This phone can still restore its own backup. A new phone will no longer ask for a password.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: async () => {
            await clearBackupPassword();
            setLocked(false);
            setShowPassword(false);
          },
        },
      ]
    );
  };

  const pickFrequency = () => {
    Alert.alert('Auto backup', null, [
      ...FREQUENCIES.map((item) => ({
        text: item.label,
        onPress: async () => {
          setFrequency(item.id);
          await AsyncStorage.setItem('@backup_auto', item.id);
        },
      })),
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const pickNetwork = () => {
    Alert.alert('Back up using', null, [
      { text: 'Wi-Fi', onPress: async () => { setNetwork('wifi'); await AsyncStorage.setItem('@backup_network', 'wifi'); } },
      { text: 'Wi-Fi or cellular', onPress: async () => { setNetwork('any'); await AsyncStorage.setItem('@backup_network', 'any'); } },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const frequencyLabel = FREQUENCIES.find((item) => item.id === frequency)?.label || 'Off';

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.block}>
        <Text style={styles.muted}>Last backup</Text>
        <Text style={styles.strong}>{lastBackup ? new Date(lastBackup).toLocaleString() : 'Never'}</Text>
        <Text style={styles.line}>{sizeLabel ? `Size: ${sizeLabel}` : 'Size: —'}</Text>
        <Text style={styles.line}>{email ? `Google Drive · ${email}` : 'Google Drive'}</Text>
      </View>

      <TouchableOpacity style={styles.backupBtn} onPress={handleBackup} disabled={busy}>
        {busy ? <ActivityIndicator color="#00A66B" /> : <Text style={styles.backupBtnText}>BACK UP</Text>}
      </TouchableOpacity>
      <Text style={styles.footer}>
        Backups are encrypted on this phone, then uploaded only to the Google Drive folder you choose. Vymera servers do not keep chat bodies. Keep your password safe — restore needs it on a new phone.
      </Text>

      <Text style={styles.section}>Auto backup</Text>
      <TouchableOpacity style={styles.row} onPress={chooseAccount}>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Google Account</Text>
          <Text style={styles.rowValue}>{email || 'None selected'}</Text>
        </View>
        <Icon name="chevron-forward" size={18} color="#8696A0" />
      </TouchableOpacity>
      <TouchableOpacity style={styles.row} onPress={pickNetwork}>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Back up using</Text>
          <Text style={styles.rowValue}>{network === 'any' ? 'Wi-Fi or cellular' : 'Wi-Fi'}</Text>
        </View>
        <Icon name="chevron-forward" size={18} color="#8696A0" />
      </TouchableOpacity>
      <TouchableOpacity style={styles.row} onPress={pickFrequency}>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Auto backup</Text>
          <Text style={styles.rowValue}>{frequencyLabel}</Text>
        </View>
        <Icon name="chevron-forward" size={18} color="#8696A0" />
      </TouchableOpacity>
      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Include videos</Text>
        </View>
        <Switch
          value={includeVideos}
          onValueChange={async (next) => {
            setIncludeVideos(next);
            await AsyncStorage.setItem('@backup_videos', next ? '1' : '0');
          }}
          trackColor={{ true: '#00A66B', false: '#ccc' }}
          thumbColor="#fff"
        />
      </View>

      <Text style={styles.section}>Encrypted backup</Text>
      <TouchableOpacity style={styles.row} onPress={() => (locked ? turnOffPassword() : setShowPassword((v) => !v))}>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>End-to-end encrypted backup</Text>
          <Text style={styles.rowValue}>{locked ? 'On' : 'Off'}</Text>
        </View>
        <Icon name="chevron-forward" size={18} color="#8696A0" />
      </TouchableOpacity>
      {showPassword && !locked && (
        <View style={styles.block}>
          <Text style={styles.note}>
            Create a password. You need it only when restoring on a different phone. This phone keeps its own key.
          </Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor="#8696A0"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
            returnKeyType="next"
          />
          <TextInput
            style={styles.input}
            value={confirm}
            onChangeText={setConfirm}
            placeholder="Confirm password"
            placeholderTextColor="#8696A0"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={turnOnPassword}
          />
          <TouchableOpacity style={styles.turnOn} onPress={turnOnPassword}>
            <Text style={styles.turnOnText}>Turn on</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={styles.footer}>
        Chats are encrypted on this phone and saved to the Google Drive folder you choose. Vymera does not keep chat bodies on the server. After you verify your number on a new phone, restore from Drive. If end-to-end encrypted backup is On, you need that password on the new phone.
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F2F5' },
  block: { backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 16 },
  muted: { fontSize: 13, color: '#667781' },
  strong: { fontSize: 16, color: '#111', marginTop: 6 },
  line: { fontSize: 15, color: '#111', marginTop: 4 },
  backupBtn: { backgroundColor: '#fff', marginTop: 8, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  backupBtnText: { color: '#00A66B', fontSize: 15, fontWeight: '700', letterSpacing: 0.4 },
  section: { fontSize: 13, color: '#667781', marginTop: 18, marginBottom: 6, marginHorizontal: 16 },
  row: {
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E9EDEF',
  },
  rowText: { flex: 1 },
  rowLabel: { fontSize: 16, color: '#111' },
  rowValue: { fontSize: 14, color: '#667781', marginTop: 2 },
  note: { fontSize: 13, color: '#667781', lineHeight: 18, marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#e5e5e5',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#111',
    marginTop: 8,
  },
  turnOn: { marginTop: 12, alignSelf: 'flex-end' },
  turnOnText: { color: '#00A66B', fontSize: 16, fontWeight: '700' },
  footer: { fontSize: 13, color: '#667781', margin: 16, lineHeight: 18 },
});

export default BackupScreen;
