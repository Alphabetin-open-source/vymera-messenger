import { Audio } from 'expo-av';

/**
 * Single shared preview player — starting a new tune always stops the previous.
 * (WhatsApp-style: only one status music preview at a time.)
 */
let current = null;
let generation = 0;

export const stopStatusTune = async () => {
  generation += 1;
  const mine = current;
  current = null;
  if (!mine) return;
  try { await mine.stopAsync(); } catch (e) {}
  try { await mine.unloadAsync(); } catch (e) {}
};

export const playStatusTune = async (uri, { loop = false, onFinished } = {}) => {
  // Bump generation first so any in-flight createAsync for a previous
  // tune will discard itself when it returns.
  const gen = ++generation;
  const prev = current;
  current = null;
  if (prev) {
    try { await prev.stopAsync(); } catch (e) {}
    try { await prev.unloadAsync(); } catch (e) {}
  }
  if (gen !== generation) return null;

  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
  } catch (e) {}
  if (gen !== generation) return null;

  const { sound } = await Audio.Sound.createAsync(
    { uri },
    { shouldPlay: true, isLooping: !!loop, volume: 1 }
  );
  if (gen !== generation) {
    try { await sound.unloadAsync(); } catch (e) {}
    return null;
  }
  current = sound;
  sound.setOnPlaybackStatusUpdate((st) => {
    if (st?.didJustFinish && !loop && current === sound) {
      stopStatusTune().catch(() => {});
      try { onFinished?.(); } catch (e) {}
    }
  });
  return sound;
};

export const isStatusTunePlaying = () => !!current;
