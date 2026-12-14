import nacl from 'tweetnacl';
import util from 'tweetnacl-util';
import * as SecureStore from 'expo-secure-store';

const KEY = 'vymera_e2ee_v1';

export function isEnvelope(content) {
  return typeof content === 'string' && content.indexOf('"boxes"') !== -1 && content.indexOf('"v":1') !== -1;
}

async function loadKeys() {
  const raw = await SecureStore.getItemAsync(KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

export async function ensureKeys() {
  const existing = await loadKeys();
  if (existing?.publicKey && existing?.secretKey) return existing;
  const pair = nacl.box.keyPair();
  const keys = {
    publicKey: util.encodeBase64(pair.publicKey),
    secretKey: util.encodeBase64(pair.secretKey),
  };
  await SecureStore.setItemAsync(KEY, JSON.stringify(keys));
  return keys;
}

export async function clearKeys() {
  try {
    await SecureStore.deleteItemAsync(KEY);
  } catch (e) {}
}

export async function encryptFor(recipients, plaintext) {
  const keys = await ensureKeys();
  const secretKey = util.decodeBase64(keys.secretKey);
  const message = util.decodeUTF8(String(plaintext));
  const boxes = {};
  (recipients || []).forEach((r) => {
    if (!r?.id || !r.publicKey) return;
    const nonce = nacl.randomBytes(nacl.box.nonceLength);
    const boxed = nacl.box(message, nonce, util.decodeBase64(r.publicKey), secretKey);
    if (!boxed) return;
    boxes[r.id] = {
      n: util.encodeBase64(nonce),
      c: util.encodeBase64(boxed),
      from: keys.publicKey,
    };
  });
  if (!Object.keys(boxes).length) return null;
  return JSON.stringify({ v: 1, boxes });
}

async function decryptEnvelope(content, myId) {
  const keys = await loadKeys();
  if (!keys || !myId) return null;
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (e) {
    return null;
  }
  const box = parsed?.boxes?.[myId];
  if (!box?.c || !box?.n || !box?.from) return null;
  const opened = nacl.box.open(
    util.decodeBase64(box.c),
    util.decodeBase64(box.n),
    util.decodeBase64(box.from),
    util.decodeBase64(keys.secretKey)
  );
  if (!opened) return null;
  return util.encodeUTF8(opened);
}

export async function openMessage(message, myId) {
  if (!message || !isEnvelope(message.content)) return message;
  const text = await decryptEnvelope(message.content, myId);
  if (text == null) {
    return { ...message, content: 'Encrypted message', locked: true };
  }
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object' && body.callType) {
      return { ...message, content: text, messageType: 'call' };
    }
    if (body && typeof body === 'object' && ('text' in body || body.messageType)) {
      return {
        ...message,
        content: body.text ?? '',
        messageType: body.messageType || message.messageType,
        mediaUrl: body.mediaUrl || message.mediaUrl,
        mediaMetadata: body.mediaMetadata || message.mediaMetadata,
        duration: body.duration || message.duration,
        replyTo: body.replyTo || message.replyTo,
        replyToContent: body.replyToContent || message.replyToContent,
        replySenderName: body.replySenderName || message.replySenderName,
        forwardedFrom: body.forwardedFrom || message.forwardedFrom || null,
      };
    }
  } catch (e) {}
  return { ...message, content: text };
}

export function plainOverCipher(prev, next) {
  if (!next) return prev;
  if (!prev) return next;
  const nextLocked = !next.content || isEnvelope(next.content) || next.locked;
  const prevReadable = prev.content && !isEnvelope(prev.content) && !prev.locked;
  if (nextLocked && prevReadable) {
    return {
      ...prev,
      ...next,
      content: prev.content,
      mediaUrl: next.mediaUrl || prev.mediaUrl,
      mediaMetadata: next.mediaMetadata || prev.mediaMetadata,
      replyTo: next.replyTo || prev.replyTo,
      replyToContent: next.replyToContent || prev.replyToContent,
      replySenderName: next.replySenderName || prev.replySenderName,
      isStarred: !!(next.isStarred || prev.isStarred),
      locked: false,
    };
  }
  return {
    ...prev,
    ...next,
    replyToContent: next.replyToContent || prev.replyToContent,
    replySenderName: next.replySenderName || prev.replySenderName,
    isStarred: !!(next.isStarred || prev.isStarred),
  };
}
