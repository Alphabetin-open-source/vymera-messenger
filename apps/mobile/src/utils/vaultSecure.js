import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import nacl from 'tweetnacl';
import util from 'tweetnacl-util';

const PIN_KEY = 'vymera_vault_mpin_v1';
const PIN_KEY_LEGACY = 'vymera_wallet_mpin_v1';
const BIO_KEY = '@vymera_vault_bio';
const BIO_KEY_LEGACY = '@vymera_wallet_bio';
const UNLOCK_SESSION = '@vymera_vault_unlocked_at';
const NOTES_KEY = '@vymera_vault_notes';
const NOTES_KEY_LEGACY = '@vymera_wallet_notes';
const SESSION_MS = 5 * 60 * 1000;

const digestPin = (pin, saltB64) => {
  const salt = util.decodeBase64(saltB64);
  // Keep legacy digest string so existing M-PINs still unlock after rename.
  const msg = util.decodeUTF8(`${pin}::vymera-wallet`);
  const mixed = new Uint8Array(salt.length + msg.length);
  mixed.set(salt, 0);
  mixed.set(msg, salt.length);
  return util.encodeBase64(nacl.hash(mixed));
};

const readPinPacked = async () => {
  let raw = null;
  try { raw = await SecureStore.getItemAsync(PIN_KEY); } catch (e) {}
  if (!raw) {
    try { raw = await SecureStore.getItemAsync(PIN_KEY_LEGACY); } catch (e) {}
  }
  if (!raw) raw = await AsyncStorage.getItem('@vault_pin');
  if (!raw) raw = await AsyncStorage.getItem('@wallet_pin');
  return raw;
};

export const hasVaultPin = async () => !!(await readPinPacked());

export const setVaultPin = async (pin) => {
  const clean = String(pin || '').replace(/\D/g, '');
  if (clean.length < 4 || clean.length > 6) throw new Error('M-PIN must be 4 to 6 digits.');
  const salt = util.encodeBase64(nacl.randomBytes(16));
  const hash = digestPin(clean, salt);
  const packed = JSON.stringify({ salt, hash });
  try { await SecureStore.setItemAsync(PIN_KEY, packed); } catch (e) {}
  await AsyncStorage.setItem('@vault_pin', packed);
  await markVaultUnlocked();
};

export const verifyVaultPin = async (pin) => {
  const raw = await readPinPacked();
  if (!raw) return false;
  const { salt, hash } = JSON.parse(raw);
  const ok = digestPin(String(pin || '').replace(/\D/g, ''), salt) === hash;
  if (ok) await markVaultUnlocked();
  return ok;
};

export const changeVaultPin = async (oldPin, newPin) => {
  const ok = await verifyVaultPin(oldPin);
  if (!ok) throw new Error('Current M-PIN is incorrect.');
  await setVaultPin(newPin);
};

export const markVaultUnlocked = async () => {
  await AsyncStorage.setItem(UNLOCK_SESSION, String(Date.now()));
};

export const isVaultSessionOpen = async () => {
  const raw = await AsyncStorage.getItem(UNLOCK_SESSION);
  const t = Number(raw || 0);
  return t > 0 && Date.now() - t < SESSION_MS;
};

export const lockVaultSession = async () => {
  await AsyncStorage.removeItem(UNLOCK_SESSION);
};

export const getBiometricEnabled = async () => {
  const v = (await AsyncStorage.getItem(BIO_KEY)) || (await AsyncStorage.getItem(BIO_KEY_LEGACY));
  return v === '1';
};

export const setBiometricEnabled = async (on) => {
  await AsyncStorage.setItem(BIO_KEY, on ? '1' : '0');
};

export const biometricAvailable = async () => {
  try {
    const has = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    return !!(has && enrolled);
  } catch (e) {
    return false;
  }
};

export const unlockWithBiometric = async () => {
  const enabled = await getBiometricEnabled();
  if (!enabled) return false;
  const available = await biometricAvailable();
  if (!available) return false;
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Unlock Vymera Vault',
    cancelLabel: 'Use M-PIN',
    disableDeviceFallback: true,
  });
  if (result.success) {
    await markVaultUnlocked();
    return true;
  }
  return false;
};

export const listVaultNotes = async () => {
  let raw = await AsyncStorage.getItem(NOTES_KEY);
  if (!raw) raw = await AsyncStorage.getItem(NOTES_KEY_LEGACY);
  return raw ? JSON.parse(raw) : [];
};

export const saveVaultNote = async ({ id, title, body }) => {
  const list = await listVaultNotes();
  if (id) {
    const next = list.map((n) => (n.id === id ? { ...n, title: title || n.title, body: body ?? n.body, updatedAt: new Date().toISOString() } : n));
    await AsyncStorage.setItem(NOTES_KEY, JSON.stringify(next));
    return next.find((n) => n.id === id);
  }
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: title || 'Note',
    body: body || '',
    createdAt: new Date().toISOString(),
  };
  list.unshift(entry);
  await AsyncStorage.setItem(NOTES_KEY, JSON.stringify(list.slice(0, 100)));
  return entry;
};

export const removeVaultNote = async (id) => {
  const list = await listVaultNotes();
  await AsyncStorage.setItem(NOTES_KEY, JSON.stringify(list.filter((n) => n.id !== id)));
};
