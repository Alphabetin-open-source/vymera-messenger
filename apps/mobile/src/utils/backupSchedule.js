import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { store } from '../redux/store';
import { saveEncryptedBackup } from './chatBackup';

const DAY = 24 * 60 * 60 * 1000;
const GAP = { daily: DAY, weekly: 7 * DAY, monthly: 30 * DAY };

export async function runScheduledBackup() {
  try {
    const frequency = await AsyncStorage.getItem('@backup_auto');
    if (!frequency || frequency === 'off' || !GAP[frequency]) return;
    const last = Number(await AsyncStorage.getItem('@backup_last_ms') || 0);
    if (Date.now() - last < GAP[frequency]) return;
    const over = await AsyncStorage.getItem('@backup_network');
    if (over !== 'any') {
      const net = await NetInfo.fetch();
      if (net.type !== 'wifi') return;
    }
    const { chats, messages } = store.getState().chat || {};
    const groupState = store.getState().group || {};
    const email = await AsyncStorage.getItem('@backup_email');
    const includeVideos = (await AsyncStorage.getItem('@backup_videos')) !== '0';
    const folder = await AsyncStorage.getItem('@backup_drive_dir');
    await saveEncryptedBackup({
      chats,
      messages,
      groups: groupState.groups,
      groupMessages: groupState.messages,
      includeVideos,
      email,
      toDrive: !!folder,
    });
  } catch (e) {}
}
