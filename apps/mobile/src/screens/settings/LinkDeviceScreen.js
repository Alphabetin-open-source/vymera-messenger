import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  ScrollView,
  Share,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Icon from 'react-native-vector-icons/Ionicons';
import api from '../../services/api';
import { ensureKeys } from '../../utils/e2ee';
import { useSocket } from '../../context/SocketContext';

const WEB_URL = 'https://api.vymera.app/web';

const parseQrPayload = (data) => {
  const s = String(data || '');
  const match = s.match(/vymera:\/\/pair\?id=([A-Za-z0-9-]+)&key=([A-Za-z0-9]+)/);
  if (match) return { id: match[1], key: match[2] };
  return null;
};

const LinkDeviceScreen = ({ navigation }) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [pairing, setPairing] = useState(null);
  const [loading, setLoading] = useState(false);
  const [devices, setDevices] = useState([]);
  const processing = useRef(false);
  const { socket: socketInstance } = useSocket() || {};

  const loadDevices = useCallback(async () => {
    try {
      const data = await api.get('/users/devices');
      const list = data.devices || [];
      setDevices(list.filter((d) => d.platform === 'web' || String(d.deviceId || '').startsWith('web-')));
    } catch (e) {
      setDevices([]);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    loadDevices();
    // Keep Linked devices in sync when web logs out from the laptop.
    const timer = setInterval(loadDevices, 5000);
    return () => clearInterval(timer);
  }, [loadDevices]));

  useEffect(() => {
    if (!socketInstance) return undefined;
    const onChanged = () => { loadDevices(); };
    socketInstance.on('devices-changed', onChanged);
    socketInstance.on('force-logout', onChanged);
    return () => {
      socketInstance.off('devices-changed', onChanged);
      socketInstance.off('force-logout', onChanged);
    };
  }, [socketInstance, loadDevices]);

  const copyLink = () => {
    Share.share({ message: WEB_URL }).catch(() => {});
  };

  const startScan = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Camera needed', 'Allow the camera so this phone can scan the code on your computer.');
        return;
      }
    }
    processing.current = false;
    setScanned(false);
    setPairing(null);
    setScanning(true);
  };

  const handleBarCodeScanned = async ({ data }) => {
    if (processing.current) return;
    const parsed = parseQrPayload(data);
    if (!parsed) return;
    processing.current = true;
    setScanned(true);
    setLoading(true);
    try {
      const keys = await ensureKeys();
      if (!keys?.publicKey || !keys?.secretKey) {
        throw new Error('Encryption keys are not ready on this phone yet. Open the app once and try again.');
      }
      const e2ee = { e2eePublicKey: keys.publicKey, e2eeSecretKey: keys.secretKey };
      // Approve QR with keys in the same request (WhatsApp-like auto unlock).
      await api.post(`/pairing/session/${parsed.id}/approve`, { secret: parsed.key, ...e2ee });
      // Belt-and-suspenders: also push a short-lived handoff so a slow web poll still unlocks.
      try {
        await api.post('/pairing/e2ee-handoff', e2ee);
      } catch (e) {}
      setScanning(false);
      await loadDevices();
      Alert.alert(
        'Device linked',
        'This computer is linked. Keep the Chrome tab open — encrypted chats unlock automatically like WhatsApp Web.'
      );
    } catch (error) {
      Alert.alert('Could not link', error.message || 'The QR code may have expired. Wait for a new code and scan again.');
      processing.current = false;
      setScanned(false);
    } finally {
      setLoading(false);
    }
  };

  const unlockWebMessages = async () => {
    setLoading(true);
    try {
      const keys = await ensureKeys();
      if (!keys?.publicKey || !keys?.secretKey) {
        Alert.alert('Could not unlock', 'Encryption keys are not ready on this phone yet.');
        return;
      }
      await api.post('/pairing/e2ee-handoff', {
        e2eePublicKey: keys.publicKey,
        e2eeSecretKey: keys.secretKey,
      });
      Alert.alert(
        'Keys sent',
        'Keep Vymera Web open on the computer. Messages should unlock within a few seconds (valid for 2 minutes).'
      );
    } catch (e) {
      Alert.alert('Could not unlock', e.message || 'Try again while the web page is open.');
    } finally {
      setLoading(false);
    }
  };

  const unlink = (device) => {
    Alert.alert('Log out this device?', device.deviceName || 'Chrome browser', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/users/devices/${device.deviceId}`);
            loadDevices();
          } catch (e) {
            Alert.alert('Could not remove', e.message || 'Try again.');
          }
        },
      },
    ]);
  };

  if (scanning) {
    return (
      <View style={styles.container}>
        <CameraView
          style={styles.camera}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={scanned ? undefined : handleBarCodeScanned}
        >
          <View style={styles.overlay}>
            <View style={styles.frame} />
            <Text style={styles.hint}>Scan the QR code on the Chrome page</Text>
          </View>
        </CameraView>
        <TouchableOpacity style={styles.cancelScan} onPress={() => setScanning(false)}>
          <Text style={styles.cancelScanText}>Cancel</Text>
        </TouchableOpacity>
        {loading && (
          <View style={styles.sheet}>
            <ActivityIndicator color="#00A66B" />
            <Text style={styles.sheetSub}>Linking this computer…</Text>
          </View>
        )}
      </View>
    );
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={styles.card}>
        <Icon name="laptop-outline" size={42} color="#00A66B" />
        <Text style={styles.title}>Use Vymera on your computer</Text>
        <Text style={styles.step}>1. On your computer, open Chrome and go to</Text>
        <TouchableOpacity onPress={copyLink}>
          <Text style={styles.url}>{WEB_URL}</Text>
        </TouchableOpacity>
        <Text style={styles.step}>2. A QR code appears on that page.</Text>
        <Text style={styles.step}>3. Tap Link a device and scan that code.</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={startScan}>
          <Icon name="qr-code-outline" size={20} color="#fff" />
          <Text style={styles.primaryBtnText}>Link a device</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={copyLink}>
          <Text style={styles.copy}>Copy link</Text>
        </TouchableOpacity>
        {devices.length > 0 && (
          <TouchableOpacity style={styles.secondaryBtn} onPress={unlockWebMessages} disabled={loading}>
            <Icon name="lock-open-outline" size={18} color="#00A66B" />
            <Text style={styles.secondaryBtnText}>
              {loading ? 'Sending…' : 'Unlock messages on computer'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <Text style={styles.section}>Linked devices ({devices.length})</Text>
      {devices.length === 0 ? (
        <Text style={styles.empty}>No computer is linked yet.</Text>
      ) : devices.map((d) => (
        <View key={d.deviceId || d.id} style={styles.deviceRow}>
          <Icon name="globe-outline" size={22} color="#075E54" />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.deviceName}>{d.deviceName || 'Chrome browser'}</Text>
            <Text style={styles.deviceSub}>
              {d.lastActive ? `Last active ${new Date(d.lastActive).toLocaleString()}` : 'Linked'}
            </Text>
          </View>
          <TouchableOpacity onPress={() => unlink(d)}>
            <Icon name="log-out-outline" size={22} color="#FF3B30" />
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F0F0F0' },
  card: {
    backgroundColor: '#fff',
    margin: 16,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
  },
  title: { fontSize: 18, fontWeight: '700', color: '#111', marginTop: 10, marginBottom: 12 },
  step: { fontSize: 14, color: '#444', alignSelf: 'stretch', marginTop: 6, lineHeight: 20 },
  url: { color: '#075E54', fontWeight: '700', fontSize: 15, marginVertical: 8 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#00A66B',
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingVertical: 12,
    marginTop: 18,
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 16, marginLeft: 8 },
  copy: { color: '#075E54', marginTop: 14, fontWeight: '600' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#00A66B',
  },
  secondaryBtnText: { color: '#00A66B', fontWeight: '700', marginLeft: 8, fontSize: 14 },
  section: { marginLeft: 20, marginTop: 8, marginBottom: 8, color: '#666', fontWeight: '700' },
  empty: { marginHorizontal: 20, color: '#888' },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    padding: 14,
  },
  deviceName: { fontSize: 16, fontWeight: '600', color: '#111' },
  deviceSub: { fontSize: 12, color: '#777', marginTop: 2 },
  container: { flex: 1, backgroundColor: '#000' },
  camera: { flex: 1 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  frame: {
    width: 240,
    height: 240,
    borderWidth: 3,
    borderColor: '#00A66B',
    borderRadius: 16,
  },
  hint: {
    color: '#fff',
    marginTop: 24,
    fontSize: 15,
    textAlign: 'center',
    paddingHorizontal: 40,
  },
  cancelScan: {
    position: 'absolute',
    top: 16,
    left: 16,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  cancelScanText: { color: '#fff', fontWeight: '700' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 24,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: '#000' },
  sheetSub: { fontSize: 14, color: '#666', marginTop: 6, marginBottom: 20 },
  sheetButtons: { flexDirection: 'row', justifyContent: 'flex-end' },
  rejectBtn: { paddingVertical: 12, paddingHorizontal: 20, marginRight: 12 },
  rejectText: { color: '#FF3B30', fontSize: 16, fontWeight: '600' },
  approveBtn: {
    backgroundColor: '#00A66B',
    borderRadius: 24,
    paddingVertical: 12,
    paddingHorizontal: 24,
    minWidth: 120,
    alignItems: 'center',
  },
  approveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});

export default LinkDeviceScreen;
