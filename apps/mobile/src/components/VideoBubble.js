import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Video } from 'expo-av';
import Icon from 'react-native-vector-icons/Ionicons';
import { toAbsoluteUrl } from '../utils/media';

/**
 * WhatsApp-style video bubble: first-frame preview + play overlay.
 * Replaces blank dark placeholders after send.
 */
const VideoBubble = ({
  uri,
  onPress,
  style,
  width = 220,
  height = 160,
  label = 'Video',
}) => {
  const abs = toAbsoluteUrl(uri);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setReady(false);
    setFailed(false);
  }, [abs]);

  const sizeStyle = {
    ...(width != null ? { width } : null),
    ...(height != null ? { height } : null),
  };

  if (!abs) {
    return (
      <View style={[styles.wrap, sizeStyle, style, styles.fallback]}>
        <Icon name="videocam" size={36} color="#fff" />
        <Text style={styles.label}>{label}</Text>
      </View>
    );
  }

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      style={[styles.wrap, sizeStyle, style]}
    >
      {!failed ? (
        <Video
          source={{ uri: abs }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          shouldPlay={false}
          isMuted
          isLooping={false}
          useNativeControls={false}
          onLoad={() => setReady(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.fallback]} />
      )}
      {!ready && !failed && (
        <View style={styles.loading}>
          <ActivityIndicator color="#fff" />
        </View>
      )}
      <View style={styles.overlay} pointerEvents="none">
        <View style={styles.playBtn}>
          <Icon name="play" size={28} color="#fff" style={{ marginLeft: 3 }} />
        </View>
        <Text style={styles.label}>{label}</Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#0B141A',
    marginBottom: 4,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111B21',
  },
  loading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  playBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  label: {
    color: '#fff',
    marginTop: 8,
    fontSize: 12,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});

export default VideoBubble;
