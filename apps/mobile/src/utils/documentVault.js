import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import nacl from 'tweetnacl';
import util from 'tweetnacl-util';
import * as FileSystem from 'expo-file-system/legacy';

const LIST_KEY = '@vymera_vault_index';
const KEY_NAME = 'vymera_vault_key_v1';
/** Soft cap — full-file crypto in JS OOM-killed mid-range Androids above ~8–12 MB. */
const MAX_BYTES = 8 * 1024 * 1024;
/** Encrypt this many plaintext bytes per part so peak heap stays small. */
const CHUNK_BYTES = 96 * 1024;

export const VAULT_CATEGORIES = [
  { id: 'id', label: 'ID', icon: 'card-outline', color: '#1565C0' },
  { id: 'finance', label: 'Finance', icon: 'cash-outline', color: '#2E7D32' },
  { id: 'medical', label: 'Medical', icon: 'medkit-outline', color: '#C62828' },
  { id: 'travel', label: 'Travel', icon: 'airplane-outline', color: '#00838F' },
  { id: 'work', label: 'Work', icon: 'briefcase-outline', color: '#6A1B9A' },
  { id: 'other', label: 'Other', icon: 'folder-outline', color: '#54656F' },
];

const vaultDir = () => {
  const root = FileSystem.documentDirectory || FileSystem.cacheDirectory;
  if (!root) throw new Error('Storage is not available on this phone.');
  return `${root}vymera-vault/`;
};

const ensureDir = async () => {
  const DIR = vaultDir();
  const info = await FileSystem.getInfoAsync(DIR);
  if (!info.exists) await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
  return DIR;
};

const vaultKey = async () => {
  let raw = null;
  try { raw = await SecureStore.getItemAsync(KEY_NAME); } catch (e) {}
  if (!raw) raw = await AsyncStorage.getItem('@vault_key');
  if (!raw) {
    raw = util.encodeBase64(nacl.randomBytes(32));
    try { await SecureStore.setItemAsync(KEY_NAME, raw); } catch (e) {}
    await AsyncStorage.setItem('@vault_key', raw);
  }
  return util.decodeBase64(raw);
};

const yieldUi = () => new Promise((r) => setTimeout(r, 0));

export const listVaultDocs = async () => {
  const raw = await AsyncStorage.getItem(LIST_KEY);
  const list = raw ? JSON.parse(raw) : [];
  return (Array.isArray(list) ? list : []).map((d) => ({
    ...d,
    category: d.category || 'other',
    favorite: !!d.favorite,
    expiresAt: d.expiresAt || null,
  }));
};

const saveIndex = async (list) => {
  await AsyncStorage.setItem(LIST_KEY, JSON.stringify(list));
};

export const guessCategory = (label = '', mime = '', name = '') => {
  const s = `${label} ${name}`.toLowerCase();
  if (/aadhaar|pan|passport|licence|license|voter|id card|national/.test(s)) return 'id';
  if (/bank|passbook|statement|invoice|tax|gst|salary|finance/.test(s)) return 'finance';
  if (/medical|hospital|prescription|report|lab|insurance|health/.test(s)) return 'medical';
  if (/ticket|visa|flight|hotel|travel|boarding/.test(s)) return 'travel';
  if (/offer|resume|cv|contract|work|office|salary slip/.test(s)) return 'work';
  if ((mime || '').startsWith('image/')) return 'id';
  return 'other';
};

export const iconForDoc = (entry) => {
  const mime = entry?.mime || '';
  if (mime.startsWith('image/')) return 'image-outline';
  if (mime.includes('pdf')) return 'document-text-outline';
  if (mime.includes('sheet') || mime.includes('excel') || /\.xlsx?$/i.test(entry?.name || '')) return 'grid-outline';
  if (mime.includes('word') || /\.docx?$/i.test(entry?.name || '')) return 'document-outline';
  const cat = VAULT_CATEGORIES.find((c) => c.id === (entry?.category || 'other'));
  return cat?.icon || 'folder-outline';
};

export const colorForDoc = (entry) => {
  const cat = VAULT_CATEGORIES.find((c) => c.id === (entry?.category || 'other'));
  return cat?.color || '#54656F';
};

const partDirFor = (DIR, id) => `${DIR}${id}/`;

const encryptChunked = async (readUri, partDir, key, knownSize) => {
  const dirInfo = await FileSystem.getInfoAsync(partDir);
  if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(partDir, { intermediates: true });

  let offset = 0;
  let parts = 0;
  let total = 0;

  while (true) {
    if (knownSize > 0 && offset >= knownSize) break;
    const length = knownSize > 0
      ? Math.min(CHUNK_BYTES, knownSize - offset)
      : CHUNK_BYTES;
    if (length <= 0) break;

    let b64 = '';
    try {
      b64 = await FileSystem.readAsStringAsync(readUri, {
        encoding: 'base64',
        position: offset,
        length,
      });
    } catch (e) {
      if (parts === 0) throw new Error('Could not read that file. Try another app or format.');
      break;
    }
    if (!b64) break;

    const bytes = util.decodeBase64(b64);
    if (!bytes || bytes.length === 0) break;

    total += bytes.length;
    if (total > MAX_BYTES) {
      throw new Error('File is too large. Use a file under about 8 MB.');
    }

    const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
    const boxed = nacl.secretbox(bytes, nonce, key);
    if (!boxed) throw new Error('Could not lock this file.');

    await FileSystem.writeAsStringAsync(
      `${partDir}${parts}.part`,
      JSON.stringify({
        n: util.encodeBase64(nonce),
        c: util.encodeBase64(boxed),
      }),
      { encoding: 'utf8' }
    );

    offset += bytes.length;
    parts += 1;
    await yieldUi();

    // Last partial chunk (or empty next read) ends the loop.
    if (bytes.length < length) break;
    // Without a known size, stop after a full chunk only when next read is empty.
    if (knownSize <= 0 && bytes.length < CHUNK_BYTES) break;
  }

  if (parts === 0 || total === 0) throw new Error('File was empty.');
  return { parts, total };
};

const decryptChunked = async (partDir, parts, key) => {
  const chunks = [];
  let total = 0;
  for (let i = 0; i < parts; i += 1) {
    const raw = await FileSystem.readAsStringAsync(`${partDir}${i}.part`, { encoding: 'utf8' });
    const packed = JSON.parse(raw);
    const plain = nacl.secretbox.open(
      util.decodeBase64(packed.c),
      util.decodeBase64(packed.n),
      key
    );
    if (!plain) throw new Error('Could not open this document.');
    chunks.push(plain);
    total += plain.length;
    await yieldUi();
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    out.set(chunks[i], o);
    o += chunks[i].length;
  }
  return out;
};

const decryptLegacyV2 = async (path, key) => {
  const raw = await FileSystem.readAsStringAsync(path, { encoding: 'utf8' });
  const packed = JSON.parse(raw);
  const plain = nacl.secretbox.open(
    util.decodeBase64(packed.c),
    util.decodeBase64(packed.n),
    key
  );
  if (!plain) throw new Error('Could not open this document.');
  if (packed.v === 2) return plain;
  // Pre-v2 stored UTF-8 bytes of a base64 string.
  return util.decodeBase64(util.encodeUTF8(plain));
};

export const addVaultDoc = async ({ uri, name, mime, label, category, expiresAt }) => {
  if (!uri) throw new Error('No file selected.');
  const DIR = await ensureDir();
  const key = await vaultKey();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const safeName = String(name || `document-${id}`).replace(/[^\w.\-()+ ]+/g, '_');
  const staged = `${FileSystem.cacheDirectory || DIR}vault-stage-${id}-${safeName}`;
  try {
    await FileSystem.copyAsync({ from: uri, to: staged });
  } catch (e) {}
  const stagedInfo = await FileSystem.getInfoAsync(staged);
  const readUri = stagedInfo.exists ? staged : uri;

  const info = await FileSystem.getInfoAsync(readUri, { size: true });
  if (!info.exists) throw new Error('Could not read that file. Try another app or format.');
  const knownSize = typeof info.size === 'number' ? info.size : 0;
  if (knownSize > MAX_BYTES) {
    throw new Error('File is too large. Use a file under about 8 MB.');
  }

  // Prefer staged copy — content:// URIs often lack size and reject ranged reads.
  let encryptUri = readUri;
  let encryptSize = knownSize;
  if (encryptSize <= 0 && stagedInfo.exists) {
    const again = await FileSystem.getInfoAsync(staged, { size: true });
    encryptSize = typeof again.size === 'number' ? again.size : 0;
    encryptUri = staged;
  }
  if (encryptSize > MAX_BYTES) {
    try { await FileSystem.deleteAsync(staged, { idempotent: true }); } catch (e) {}
    throw new Error('File is too large. Use a file under about 8 MB.');
  }

  const partDir = partDirFor(DIR, id);
  let parts = 0;
  let total = 0;
  try {
    if (encryptSize <= 0) {
      // Last resort: whole-file read with hard base64 length guard (avoids infinite loop).
      const b64 = await FileSystem.readAsStringAsync(encryptUri, { encoding: 'base64' });
      if (!b64) throw new Error('File was empty.');
      if (b64.length > MAX_BYTES * 1.4) {
        throw new Error('File is too large. Use a file under about 8 MB.');
      }
      const bytes = util.decodeBase64(b64);
      if (!bytes.length) throw new Error('File was empty.');
      if (bytes.length > MAX_BYTES) {
        throw new Error('File is too large. Use a file under about 8 MB.');
      }
      await FileSystem.makeDirectoryAsync(partDir, { intermediates: true });
      // Split into chunks so we never hold ciphertext+plaintext of a big file twice.
      for (let offset = 0, i = 0; offset < bytes.length; i += 1, offset += CHUNK_BYTES) {
        const slice = bytes.subarray(offset, Math.min(offset + CHUNK_BYTES, bytes.length));
        const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
        const boxed = nacl.secretbox(slice, nonce, key);
        if (!boxed) throw new Error('Could not lock this file.');
        await FileSystem.writeAsStringAsync(
          `${partDir}${i}.part`,
          JSON.stringify({
            n: util.encodeBase64(nonce),
            c: util.encodeBase64(boxed),
          }),
          { encoding: 'utf8' }
        );
        parts = i + 1;
        await yieldUi();
      }
      total = bytes.length;
    } else {
      const result = await encryptChunked(encryptUri, partDir, key, encryptSize);
      parts = result.parts;
      total = result.total;
    }
  } catch (e) {
    try { await FileSystem.deleteAsync(partDir, { idempotent: true }); } catch (err) {}
    try { await FileSystem.deleteAsync(staged, { idempotent: true }); } catch (err) {}
    throw e;
  }

  try { await FileSystem.deleteAsync(staged, { idempotent: true }); } catch (e) {}

  const entry = {
    id,
    name: safeName,
    label: label || safeName || 'Document',
    mime: mime || 'application/octet-stream',
    category: category || guessCategory(label, mime, safeName),
    favorite: false,
    expiresAt: expiresAt || null,
    createdAt: new Date().toISOString(),
    path: partDir,
    version: 3,
    parts,
    size: total,
  };
  const list = await listVaultDocs();
  list.unshift(entry);
  await saveIndex(list);
  pushVaultToCloud().catch(() => {});
  return entry;
};

export const updateVaultDoc = async (id, patch) => {
  const list = await listVaultDocs();
  const next = list.map((d) => (d.id === id ? { ...d, ...patch, id: d.id, path: d.path, version: d.version, parts: d.parts } : d));
  await saveIndex(next);
  return next.find((d) => d.id === id);
};

export const toggleVaultFavorite = async (id) => {
  const list = await listVaultDocs();
  const hit = list.find((d) => d.id === id);
  if (!hit) return null;
  return updateVaultDoc(id, { favorite: !hit.favorite });
};

export const openVaultDoc = async (entry) => {
  if (!entry?.path) throw new Error('Could not open this document.');
  const key = await vaultKey();
  let plain;
  if (entry.version === 3 || String(entry.path).endsWith('/')) {
    const parts = entry.parts || 0;
    if (!parts) throw new Error('Could not open this document.');
    plain = await decryptChunked(entry.path, parts, key);
  } else {
    plain = await decryptLegacyV2(entry.path, key);
  }

  const base64 = util.encodeBase64(plain);
  const safeName = String(entry.name || 'document').replace(/[^\w.\-()+ ]+/g, '_');
  const out = `${FileSystem.cacheDirectory || vaultDir()}vault-open-${entry.id}-${safeName}`;
  await FileSystem.writeAsStringAsync(out, base64, { encoding: 'base64' });
  return out;
};

export const removeVaultDoc = async (id) => {
  const list = await listVaultDocs();
  const hit = list.find((d) => d.id === id);
  if (hit?.path) {
    try { await FileSystem.deleteAsync(hit.path, { idempotent: true }); } catch (e) {}
  }
  await saveIndex(list.filter((d) => d.id !== id));
  pushVaultToCloud().catch(() => {});
};

/**
 * Upload encrypted vault (ciphertext + wrapped key material) so docs
 * survive a phone change. Server never sees plaintext.
 */
export const pushVaultToCloud = async () => {
  try {
    const api = (await import('../services/api')).default;
    const keyB64 = util.encodeBase64(await vaultKey());
    const list = await listVaultDocs();
    const docs = [];
    for (const entry of list.slice(0, 40)) {
      try {
        const parts = [];
        const n = entry.parts || 0;
        for (let i = 0; i < n; i += 1) {
          const raw = await FileSystem.readAsStringAsync(`${entry.path}${i}.part`, { encoding: 'utf8' });
          parts.push(raw);
        }
        docs.push({
          id: entry.id,
          name: entry.name,
          label: entry.label,
          mime: entry.mime,
          category: entry.category,
          favorite: !!entry.favorite,
          expiresAt: entry.expiresAt,
          createdAt: entry.createdAt,
          version: entry.version || 3,
          parts,
          size: entry.size || 0,
        });
      } catch (e) {}
    }
    await api.put('/users/vault', { package: { v: 1, keyB64, docs } });
  } catch (e) {
    // Offline / first launch — local vault still works.
  }
};

/** Restore encrypted vault onto this phone after login / device change. */
export const pullVaultFromCloud = async () => {
  try {
    const api = (await import('../services/api')).default;
    const res = await api.get('/users/vault');
    const pkg = res?.package;
    if (!pkg?.keyB64 || !Array.isArray(pkg.docs) || !pkg.docs.length) return { restored: 0 };

    // Prefer existing local key if present; otherwise adopt cloud key.
    let raw = null;
    try { raw = await SecureStore.getItemAsync(KEY_NAME); } catch (e) {}
    if (!raw) raw = await AsyncStorage.getItem('@vault_key');
    if (!raw) {
      raw = pkg.keyB64;
      try { await SecureStore.setItemAsync(KEY_NAME, raw); } catch (e) {}
      await AsyncStorage.setItem('@vault_key', raw);
    }

    const DIR = await ensureDir();
    const local = await listVaultDocs();
    const have = new Set(local.map((d) => d.id));
    let restored = 0;
    for (const doc of pkg.docs) {
      if (!doc?.id || have.has(doc.id)) continue;
      const partDir = partDirFor(DIR, doc.id);
      await FileSystem.makeDirectoryAsync(partDir, { intermediates: true });
      const parts = Array.isArray(doc.parts) ? doc.parts : [];
      for (let i = 0; i < parts.length; i += 1) {
        await FileSystem.writeAsStringAsync(`${partDir}${i}.part`, parts[i], { encoding: 'utf8' });
      }
      local.unshift({
        id: doc.id,
        name: doc.name,
        label: doc.label || doc.name,
        mime: doc.mime || 'application/octet-stream',
        category: doc.category || 'other',
        favorite: !!doc.favorite,
        expiresAt: doc.expiresAt || null,
        createdAt: doc.createdAt || new Date().toISOString(),
        path: partDir,
        version: doc.version || 3,
        parts: parts.length,
        size: doc.size || 0,
      });
      restored += 1;
      have.add(doc.id);
    }
    if (restored) await saveIndex(local);
    return { restored };
  } catch (e) {
    return { restored: 0 };
  }
};

export const vaultExpirySoon = (entry, withinDays = 30) => {
  if (!entry?.expiresAt) return false;
  const t = Date.parse(entry.expiresAt);
  if (!t) return false;
  const left = t - Date.now();
  return left >= 0 && left <= withinDays * 24 * 60 * 60 * 1000;
};

export const vaultExpired = (entry) => {
  if (!entry?.expiresAt) return false;
  const t = Date.parse(entry.expiresAt);
  return !!t && t < Date.now();
};
