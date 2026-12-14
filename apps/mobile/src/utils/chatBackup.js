import nacl from 'tweetnacl';
import util from 'tweetnacl-util';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { readLatestBackupFile, saveBackupFile } from './driveBackup';

const KEY = 'vymera_backup_key_v1';
const WRAP = 'vymera_backup_wrap_v1';

function stripVideos(messages) {
  const next = {};
  Object.entries(messages || {}).forEach(([id, list]) => {
    next[id] = (list || []).filter((m) => m?.messageType !== 'video');
  });
  return next;
}

function passwordKey(password, saltB64) {
  const salt = util.decodeBase64(saltB64);
  const pass = util.decodeUTF8(String(password));
  const seed = new Uint8Array(salt.length + pass.length);
  seed.set(salt, 0);
  seed.set(pass, salt.length);
  let state = seed;
  for (let i = 0; i < 1500; i += 1) state = nacl.hash(state);
  return state.slice(0, 32);
}

async function ensureKey() {
  let raw = null;
  try { raw = await SecureStore.getItemAsync(KEY); } catch (e) {}
  if (!raw) raw = await AsyncStorage.getItem('@backup_key');
  if (!raw) {
    raw = util.encodeBase64(nacl.randomBytes(32));
    try { await SecureStore.setItemAsync(KEY, raw); } catch (e) {}
    await AsyncStorage.setItem('@backup_key', raw);
  }
  return util.decodeBase64(raw);
}

export function buildBackupPayload({ chats, messages, groups, groupMessages, includeVideos, email }) {
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    email: email || '',
    chats: chats || [],
    messages: includeVideos ? (messages || {}) : stripVideos(messages),
    groups: groups || [],
    groupMessages: includeVideos ? (groupMessages || {}) : stripVideos(groupMessages),
  };
}

export async function clearBackupPassword() {
  await SecureStore.deleteItemAsync(WRAP).catch(() => {});
  await AsyncStorage.removeItem('@backup_wrap').catch(() => {});
  await AsyncStorage.setItem('@backup_locked', '0');
}

async function readWrap() {
  try {
    const raw = await SecureStore.getItemAsync(WRAP);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  try {
    const raw = await AsyncStorage.getItem('@backup_wrap');
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return null;
}

export async function setBackupPassword(password) {
  const value = String(password || '').trim();
  if (value.length < 4) throw new Error('Use at least 4 characters.');
  const key = await ensureKey();
  const salt = nacl.randomBytes(16);
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const boxed = nacl.secretbox(key, nonce, passwordKey(value, util.encodeBase64(salt)));
  if (!boxed) throw new Error('Could not lock the backup key.');
  const wrap = {
    salt: util.encodeBase64(salt),
    n: util.encodeBase64(nonce),
    c: util.encodeBase64(boxed),
  };
  const packed = JSON.stringify(wrap);
  let saved = false;
  try {
    await SecureStore.setItemAsync(WRAP, packed);
    saved = true;
  } catch (e) {}
  await AsyncStorage.setItem('@backup_wrap', packed);
  await AsyncStorage.setItem('@backup_locked', '1');
  if (!saved) {
    // The keystore can refuse a write on some phones. The wrapped key
    // is still on this phone, and the backup file carries the same wrap.
  }
  return wrap;
}

export async function encryptBackup(payload) {
  const key = await ensureKey();
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const boxed = nacl.secretbox(util.decodeUTF8(JSON.stringify(payload)), nonce, key);
  const wrap = await readWrap();
  return {
    v: 1,
    kind: 'vymera-backup',
    createdAt: payload.createdAt,
    n: util.encodeBase64(nonce),
    c: util.encodeBase64(boxed),
    wrap,
  };
}

export async function decryptBackup(envelope, password) {
  if (!envelope || envelope.kind !== 'vymera-backup' || !envelope.c || !envelope.n) return null;
  let key = null;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (raw) key = util.decodeBase64(raw);
  } catch (e) {}
  if (!key) {
    try {
      const raw = await AsyncStorage.getItem('@backup_key');
      if (raw) key = util.decodeBase64(raw);
    } catch (e) {}
  }
  if (!key && password && envelope.wrap?.c) {
    const opened = nacl.secretbox.open(
      util.decodeBase64(envelope.wrap.c),
      util.decodeBase64(envelope.wrap.n),
      passwordKey(password, envelope.wrap.salt)
    );
    if (!opened) return { badPassword: true };
    key = opened;
    await SecureStore.setItemAsync(KEY, util.encodeBase64(key));
  }
  if (!key) return { needsPassword: !!envelope.wrap };
  const plain = nacl.secretbox.open(
    util.decodeBase64(envelope.c),
    util.decodeBase64(envelope.n),
    key
  );
  if (!plain) return null;
  return JSON.parse(util.encodeUTF8(plain));
}

export async function saveEncryptedBackup({ chats, messages, groups, groupMessages, includeVideos, email, toDrive }) {
  const payload = buildBackupPayload({ chats, messages, groups, groupMessages, includeVideos, email });
  const envelope = await encryptBackup(payload);
  if (!toDrive) {
    throw new Error('Choose a Google Drive folder. Chats are not stored on the Vymera server.');
  }
  const drive = await saveBackupFile(envelope);
  if (!drive?.ok) throw new Error(drive?.reason || 'Could not save the backup to Google Drive.');
  const now = Date.now();
  await AsyncStorage.setItem('@backup_last_ms', String(now));
  await AsyncStorage.setItem('@backup_last_bytes', String(envelope.c.length));
  return { envelope, drive, at: now };
}

export async function loadRemoteBackup() {
  try {
    return await readLatestBackupFile();
  } catch (e) {
    return null;
  }
}
