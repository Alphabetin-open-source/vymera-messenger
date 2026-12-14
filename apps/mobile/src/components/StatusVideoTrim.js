import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, TouchableOpacity, ActivityIndicator, Alert,
} from 'react-native';
import { Video } from 'expo-av';
import Icon from 'react-native-vector-icons/Ionicons';
import { trimVideoToWindow } from '../utils/videoTrim';

const WINDOW_MS = 30000;

/**
 * WhatsApp-style 30s clip picker for status videos longer than 30 seconds.
 */
const StatusVideoTrim = ({ visible, uri, durationSec = 0, onCancel, onDone }) => {
  const videoRef = useRef(null);
  const [startMs, setStartMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const totalMs = Math.max(WINDOW_MS, Math.round((Number(durationSec) || 0) * 1000));
  const maxStart = Math.max(0, totalMs - WINDOW_MS);

  useEffect(() => {
    if (!visible) return;
    setStartMs(0);
    setBusy(false);
  }, [visible, uri]);

  useEffect(() => {
    if (!visible || !videoRef.current) return;
    videoRef.current.setPositionAsync(startMs).catch(() => {});
  }, [startMs, visible]);

  const nudge = (delta) => {
    setStartMs((s) => Math.max(0, Math.min(maxStart, s + delta)));
  };

  const confirm = async () => {
    try {
      setBusy(true);
      const clipped = await trimVideoToWindow(uri, startMs, WINDOW_MS);
      if (clipped.untrimmed && totalMs > WINDOW_MS + 500) {
        Alert.alert(
          'Trim',
          'Could not cut this video on this phone. Pick a clip under 30 seconds, or record with the in-app camera.'
        );
        return;
      }
      onDone?.(clipped);
    } catch (e) {
      Alert.alert('Trim', e?.message || 'Could not trim this video.');
    } finally {
      setBusy(false);
    }
  };

  const endSec = Math.round((startMs + WINDOW_MS) / 1000);
  const startSec = Math.round(startMs / 1000);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={styles.screen}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onCancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Icon name="close" size={26} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.title}>Trim to 30 seconds</Text>
          <View style={{ width: 26 }} />
        </View>
        <Video
          ref={videoRef}
          source={{ uri }}
          style={styles.video}
          resizeMode="contain"
          shouldPlay
          isLooping
          isMuted={false}
        />
        <Text style={styles.hint}>
          Choose any 30s part — like WhatsApp Status ({startSec}s – {endSec}s)
        </Text>
        <View style={styles.controls}>
          <TouchableOpacity style={styles.nudge} onPress={() => nudge(-5000)} disabled={busy}>
            <Icon name="play-back" size={22} color="#fff" />
            <Text style={styles.nudgeText}>-5s</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.nudge} onPress={() => nudge(-1000)} disabled={busy}>
            <Text style={styles.nudgeText}>-1s</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.nudge} onPress={() => nudge(1000)} disabled={busy}>
            <Text style={styles.nudgeText}>+1s</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.nudge} onPress={() => nudge(5000)} disabled={busy}>
            <Icon name="play-forward" size={22} color="#fff" />
            <Text style={styles.nudgeText}>+5s</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.done} onPress={confirm} disabled={busy}>
          {busy ? <ActivityIndicator color="#075E54" /> : <Text style={styles.doneText}>Use this clip</Text>}
        </TouchableOpacity>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#111', paddingTop: 48, paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { color: '#fff', fontWeight: '800', fontSize: 17 },
  video: { width: '100%', height: '52%', backgroundColor: '#000', borderRadius: 12 },
  hint: { color: '#ccc', textAlign: 'center', marginTop: 16, lineHeight: 20 },
  controls: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20 },
  nudge: {
    flex: 1, marginHorizontal: 4, backgroundColor: '#333', borderRadius: 12,
    paddingVertical: 12, alignItems: 'center',
  },
  nudgeText: { color: '#fff', fontWeight: '700', marginTop: 2 },
  done: {
    marginTop: 24, backgroundColor: '#fff', borderRadius: 28, minHeight: 52,
    alignItems: 'center', justifyContent: 'center',
  },
  doneText: { color: '#075E54', fontWeight: '800', fontSize: 16 },
});

export default StatusVideoTrim;
