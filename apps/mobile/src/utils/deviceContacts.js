import { NativeModules, PermissionsAndroid, Platform, Linking, Alert } from 'react-native';

let pendingRequest = null;

export async function requestContactsAccess() {
  if (Platform.OS !== 'android') return 'unavailable';
  const perm = PermissionsAndroid.PERMISSIONS.READ_CONTACTS;
  try {
    if (await PermissionsAndroid.check(perm)) return 'granted';
    if (pendingRequest) return pendingRequest;
    pendingRequest = PermissionsAndroid.request(perm)
      .then((res) => {
        if (res === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
        if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'never_ask_again';
        return 'denied';
      })
      .catch(() => 'denied')
      .finally(() => { pendingRequest = null; });
    return pendingRequest;
  } catch (e) {
    return 'denied';
  }
}

export async function ensureContactsPermission() {
  return (await requestContactsAccess()) === 'granted';
}

export function openContactsSettings() {
  Alert.alert(
    'Contacts permission',
    'Allow contacts so Vymera can show people from your phone book who use the app.',
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open settings', onPress: () => Linking.openSettings() },
    ]
  );
}

export async function loadDeviceContacts() {
  if (!NativeModules.VymeraContacts?.getContacts) return [];
  const rows = await NativeModules.VymeraContacts.getContacts();
  const seen = new Set();
  const out = [];
  for (const row of rows || []) {
    const digits = String(row.number || '').replace(/\D/g, '').slice(-10);
    if (digits.length < 10 || seen.has(digits)) continue;
    seen.add(digits);
    out.push({
      name: (row.name || '').trim() || digits,
      number: row.number,
      digits,
    });
  }
  return out;
}
