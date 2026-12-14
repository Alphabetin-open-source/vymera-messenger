import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Share,
  ActivityIndicator,
  Image,
  BackHandler,
} from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Icon from 'react-native-vector-icons/Ionicons';
import UserQRCode from '../../components/UserQRCode';
import { searchByAlphaId, getProfile } from '../../services/userService';
import { createChatAsync } from '../../redux/slices/chatSlice';
import { updateUser } from '../../redux/slices/authSlice';
import { toAbsoluteUrl } from '../../utils/media';

const parseUserQr = (data) => {
  const s = String(data || '').trim();
  const match = s.match(/vymera:\/\/u\/([A-Za-z0-9-]+)/i);
  if (match) return match[1];
  if (/^AC-[A-Za-z0-9-]{6,}$/i.test(s)) return s;
  return null;
};

const MyQRCodeScreen = ({ navigation }) => {
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const [tab, setTab] = useState('my');
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const processing = useRef(false);
  const [alphaId, setAlphaId] = useState(user?.alphaId || '');

  const leave = () => {
    if (tab === 'scan') {
      setTab('my');
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MainTabs');
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => sub.remove();
  }, [tab, navigation]);

  useEffect(() => {
    getProfile()
      .then((res) => {
        const profile = res?.user || res;
        if (profile?.alphaId) setAlphaId(profile.alphaId);
        if (profile?.alphaId || profile?.fullName) dispatch(updateUser(profile));
      })
      .catch(() => {});
  }, [dispatch]);

  const displayId = /^AC-/i.test(alphaId) ? alphaId : '';

  const shareCode = () => {
    Share.share({
      message: `Add me on Vymera. Scan my QR code${displayId ? `, or search my ID: ${displayId}` : ''}.`,
    }).catch(() => {});
  };

  const openPeer = async (found) => {
    const peerId = found._id || found.id;
    const result = await dispatch(createChatAsync(peerId));
    const chat = result.payload?.chat || result.payload;
    const newChatId = chat?._id || chat?.id;
    const otherUser = {
      id: peerId,
      _id: peerId,
      fullName: found.fullName,
      profilePicture: found.profilePicture,
      username: found.username,
    };
    setTab('my');
    if (createChatAsync.fulfilled.match(result) && newChatId) {
      navigation.navigate('Chat', { chatId: newChatId, otherUser });
      return;
    }
    navigation.navigate('ContactProfile', {
      peerId,
      peerName: found.fullName,
      peerAvatar: found.profilePicture,
      peerUsername: found.username,
      peerAbout: found.bio,
    });
  };

  const handleBarCodeScanned = async ({ data }) => {
    if (processing.current) return;
    const scannedId = parseUserQr(data);
    if (!scannedId) {
      processing.current = true;
      Alert.alert('Not a Vymera code', 'This QR code is not a Vymera user code.');
      setTimeout(() => { processing.current = false; }, 2000);
      return;
    }
    processing.current = true;
    setBusy(true);
    try {
      const res = await searchByAlphaId(scannedId);
      const found = res?.user || res?.data?.user || null;
      if (!found || !(found._id || found.id)) {
        Alert.alert('Not found', 'No Vymera user matches this QR code.');
        return;
      }
      const myId = user?._id || user?.id;
      const peerId = found._id || found.id;
      if (peerId === myId) {
        Alert.alert('That is you', 'You scanned your own QR code.');
        return;
      }
      await openPeer(found);
    } catch (e) {
      Alert.alert('Not found', 'No Vymera user matches this QR code.');
    } finally {
      setBusy(false);
      setTimeout(() => { processing.current = false; }, 1500);
    }
  };

  const openScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Permission needed', 'Camera access is required to scan QR codes.');
        return;
      }
    }
    setTab('scan');
  };

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={leave} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} style={styles.backBtn}>
          <Icon name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.topTitle}>{tab === 'scan' ? 'Scan code' : 'My QR code'}</Text>
        <View style={styles.backBtn} />
      </View>

      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'my' && styles.tabBtnActive]}
          onPress={() => setTab('my')}
        >
          <Text style={[styles.tabText, tab === 'my' && styles.tabTextActive]}>My code</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'scan' && styles.tabBtnActive]}
          onPress={openScanner}
        >
          <Text style={[styles.tabText, tab === 'scan' && styles.tabTextActive]}>Scan code</Text>
        </TouchableOpacity>
      </View>

      {tab === 'my' ? (
        <View style={styles.qrPane}>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              {user?.profilePicture ? (
                <Image source={{ uri: toAbsoluteUrl(user.profilePicture) }} style={styles.avatar} />
              ) : (
                <Icon name="person-circle" size={40} color="#00A66B" />
              )}
              <View style={{ marginLeft: 10, flex: 1 }}>
                <Text style={styles.name}>{user?.fullName || 'Me'}</Text>
                <Text style={styles.sub}>Vymera contact</Text>
              </View>
            </View>
            <View style={styles.qrWrap}>
              <UserQRCode size={230} />
            </View>
            {!!displayId && <Text style={styles.codeId}>{displayId}</Text>}
            <Text style={styles.hint}>
              Someone on Vymera can scan this code and open a chat with you. No phone number is shared.
            </Text>
          </View>
          <TouchableOpacity style={styles.shareBtn} onPress={shareCode}>
            <Icon name="share-social-outline" size={20} color="#fff" />
            <Text style={styles.shareText}>Share</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.scanPane}>
          {permission?.granted ? (
            <View style={styles.cameraWrap}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={busy ? undefined : handleBarCodeScanned}
              />
              <View style={styles.frame} pointerEvents="none" />
              <Text style={styles.scanHint}>Point at a Vymera QR code</Text>
            </View>
          ) : (
            <View style={styles.permBox}>
              <Icon name="camera-outline" size={48} color="#999" />
              <Text style={styles.permText}>Camera access is needed to scan a QR code.</Text>
              <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
                <Text style={styles.permBtnText}>Allow camera</Text>
              </TouchableOpacity>
            </View>
          )}
          {busy && (
            <View style={styles.busyOverlay}>
              <ActivityIndicator size="large" color="#fff" />
            </View>
          )}
        </View>
      )}
    </View>
  );
};

const GREEN = '#00A66B';
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F0F0' },
  topBar: {
    backgroundColor: GREEN,
    paddingTop: 48,
    paddingBottom: 12,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: { width: 44, height: 36, alignItems: 'center', justifyContent: 'center' },
  topTitle: { flex: 1, textAlign: 'center', color: '#fff', fontSize: 18, fontWeight: '700' },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  tabBtn: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabBtnActive: { borderBottomWidth: 3, borderBottomColor: GREEN },
  tabText: { fontSize: 15, color: '#666', fontWeight: '500' },
  tabTextActive: { color: GREEN, fontWeight: '700' },
  qrPane: { flex: 1, alignItems: 'center', paddingTop: 24 },
  card: {
    width: '86%',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#eee' },
  name: { fontSize: 18, fontWeight: '700', color: '#111' },
  sub: { fontSize: 13, color: '#777' },
  qrWrap: { marginVertical: 18, padding: 12, backgroundColor: '#fff', borderRadius: 12 },
  codeId: { fontSize: 15, fontWeight: '700', color: '#075E54', marginBottom: 8 },
  hint: { fontSize: 12, color: '#888', textAlign: 'center', lineHeight: 17 },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: GREEN,
    marginTop: 22,
    paddingHorizontal: 26,
    paddingVertical: 12,
    borderRadius: 24,
  },
  shareText: { color: '#fff', fontWeight: '700', fontSize: 15, marginLeft: 8 },
  scanPane: { flex: 1 },
  cameraWrap: { flex: 1 },
  frame: {
    position: 'absolute',
    top: '22%',
    left: '15%',
    width: '70%',
    height: '42%',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.9)',
    borderRadius: 16,
  },
  scanHint: {
    position: 'absolute',
    bottom: 28,
    left: 24,
    right: 24,
    textAlign: 'center',
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 },
  permText: { color: '#555', marginVertical: 16, textAlign: 'center' },
  permBtn: { backgroundColor: GREEN, paddingHorizontal: 24, paddingVertical: 10, borderRadius: 20 },
  permBtnText: { color: '#fff', fontWeight: '600' },
  busyOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default MyQRCodeScreen;
