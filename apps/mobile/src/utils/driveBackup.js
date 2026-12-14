import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

const DIR_KEY = '@backup_drive_dir';
const { StorageAccessFramework } = FileSystem;

export async function getDriveFolder() {
  return AsyncStorage.getItem(DIR_KEY);
}

export async function chooseDriveFolder() {
  const result = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!result.granted || !result.directoryUri) return null;
  await AsyncStorage.setItem(DIR_KEY, result.directoryUri);
  return result.directoryUri;
}

export async function saveBackupFile(data) {
  const dir = await getDriveFolder();
  if (!dir) return { ok: false, reason: 'Choose a Google Drive folder first.' };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const uri = await StorageAccessFramework.createFileAsync(dir, `vymera-backup-${stamp}`, 'application/json');
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(data));
  return { ok: true, uri };
}

export async function readLatestBackupFile() {
  const dir = await getDriveFolder();
  if (!dir) return null;
  const files = await StorageAccessFramework.readDirectoryAsync(dir);
  const backups = (files || [])
    .filter((uri) => decodeURIComponent(uri).toLowerCase().includes('vymera-backup'))
    .sort();
  if (!backups.length) return null;
  const content = await FileSystem.readAsStringAsync(backups[backups.length - 1]);
  return JSON.parse(content);
}
