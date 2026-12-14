import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import Icon from 'react-native-vector-icons/Ionicons';

// In-app camera. The phone's own camera app exposes modes this app does
// not have, including 5K, so capture stays inside Vymera.
const InAppCamera = ({ visible, allowVideo = true, onClose, onCapture }) => {
  const camera = useRef(null);
  const [facing, setFacing] = useState('back');
  const [recording, setRecording] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();

  useEffect(() => {
    if (visible && permission && !permission.granted) requestPermission();
  }, [visible, permission, requestPermission]);

  const takePhoto = async () => {
    if (!camera.current || recording) return;
    const photo = await camera.current.takePictureAsync({ quality: 0.55 });
    if (!photo?.uri) return;
    onCapture({
      uri: photo.uri,
      mimeType: 'image/jpeg',
      type: 'image',
      fileName: `photo-${Date.now()}.jpg`,
    });
  };

  const toggleVideo = async () => {
    if (!camera.current) return;
    if (recording) {
      camera.current.stopRecording();
      return;
    }
    if (!mic?.granted) {
      const asked = await requestMic();
      if (!asked.granted) return;
    }
    setRecording(true);
    try {
      const video = await camera.current.recordAsync({ maxDuration: 30 });
      if (video?.uri) {
        onCapture({
          uri: video.uri,
          mimeType: 'video/mp4',
          type: 'video',
          fileName: `video-${Date.now()}.mp4`,
          duration: 30000,
        });
      }
    } catch (e) {
    } finally {
      setRecording(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        {permission?.granted ? (
          <CameraView ref={camera} style={styles.camera} facing={facing} mode="video" />
        ) : (
          <View style={styles.camera}>
            <Text style={styles.hint}>Camera permission is required.</Text>
          </View>
        )}
        <View style={styles.top}>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Icon name="close" size={30} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}>
            <Icon name="camera-reverse-outline" size={28} color="#fff" />
          </TouchableOpacity>
        </View>
        <View style={styles.bottom}>
          <TouchableOpacity style={styles.shutter} onPress={takePhoto} />
          {allowVideo && (
            <TouchableOpacity style={[styles.videoBtn, recording && styles.videoOn]} onPress={toggleVideo}>
              <Text style={styles.videoText}>{recording ? 'Stop' : 'Video 30s'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  camera: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hint: { color: '#fff', padding: 24, textAlign: 'center' },
  top: {
    position: 'absolute',
    top: 48,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  bottom: {
    position: 'absolute',
    bottom: 36,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  shutter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#fff',
    borderWidth: 4,
    borderColor: '#00A66B',
  },
  videoBtn: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  videoOn: { backgroundColor: '#FF3B30' },
  videoText: { color: '#fff', fontWeight: '700' },
});

export default InAppCamera;
