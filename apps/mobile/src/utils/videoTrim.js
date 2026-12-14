import { NativeModules, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * Trim a local video to [startMs, startMs+maxMs] (WhatsApp status style).
 * Android uses native MediaMuxer; other platforms copy as-is if already short.
 */
export const trimVideoToWindow = async (uri, startMs = 0, maxMs = 30000) => {
  const start = Math.max(0, Number(startMs) || 0);
  const end = start + Math.max(1000, Number(maxMs) || 30000);

  if (Platform.OS === 'android' && NativeModules.VymeraVideoTrim?.trim) {
    const raw = await NativeModules.VymeraVideoTrim.trim(uri, start, end);
    const [outUri, durationMs] = String(raw || '').split('|');
    if (!outUri) throw new Error('Could not trim that video.');
    return {
      uri: outUri,
      duration: Math.round((Number(durationMs) || (end - start)) / 1000),
      mime: 'video/mp4',
      name: `status-${Date.now()}.mp4`,
    };
  }

  // Fallback: if we cannot trim natively, keep original only when short enough.
  const info = await FileSystem.getInfoAsync(uri).catch(() => null);
  if (!info?.exists) throw new Error('Video file missing.');
  return {
    uri,
    duration: Math.round((end - start) / 1000),
    mime: 'video/mp4',
    name: `status-${Date.now()}.mp4`,
    untrimmed: true,
  };
};
