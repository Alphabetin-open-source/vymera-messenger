import * as FileSystem from 'expo-file-system/legacy';
import { toAbsoluteUrl } from './media';

const DIR = () => `${FileSystem.cacheDirectory || FileSystem.documentDirectory}vymera-status-cache/`;

const ensureDir = async () => {
  const dir = DIR();
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  return dir;
};

const keyFor = (url) => {
  const abs = toAbsoluteUrl(url) || String(url || '');
  let h = 0;
  for (let i = 0; i < abs.length; i += 1) h = ((h << 5) - h) + abs.charCodeAt(i);
  const ext = (abs.split('?')[0].match(/\.(mp4|jpg|jpeg|png|webp|gif)$/i) || ['.bin'])[0];
  return `s${Math.abs(h)}${ext}`;
};

/** Download once; later views reuse the local file (WhatsApp-style). */
export const resolveStatusMediaUri = async (remoteUrl) => {
  const abs = toAbsoluteUrl(remoteUrl);
  if (!abs) return null;
  if (abs.startsWith('file://') || abs.startsWith('/')) return abs;
  try {
    const dir = await ensureDir();
    const path = `${dir}${keyFor(abs)}`;
    const info = await FileSystem.getInfoAsync(path);
    if (info.exists && info.size > 0) return path;
    const result = await FileSystem.downloadAsync(abs, path);
    return result?.uri || path;
  } catch (e) {
    return abs;
  }
};
