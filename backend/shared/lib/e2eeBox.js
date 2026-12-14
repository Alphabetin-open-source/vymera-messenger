const nacl = require('tweetnacl');
const util = require('tweetnacl-util');

function isEnvelope(content) {
  if (typeof content !== 'string' || content.indexOf('"boxes"') === -1) return false;
  try {
    const parsed = JSON.parse(content);
    return parsed && parsed.v === 1 && parsed.boxes && typeof parsed.boxes === 'object';
  } catch (e) {
    return false;
  }
}

// Box to each recipient's public key. The secret used here is discarded by
// the caller when it is only an ephemeral delivery key.
function sealFor(recipients, plaintext, secretKeyB64, publicKeyB64) {
  const secretKey = util.decodeBase64(secretKeyB64);
  const message = util.decodeUTF8(String(plaintext));
  const boxes = {};
  (recipients || []).forEach((r) => {
    if (!r || !r.id || !r.publicKey) return;
    try {
      const nonce = nacl.randomBytes(nacl.box.nonceLength);
      const boxed = nacl.box(message, nonce, util.decodeBase64(r.publicKey), secretKey);
      if (!boxed) return;
      boxes[r.id] = {
        n: util.encodeBase64(nonce),
        c: util.encodeBase64(boxed),
        from: publicKeyB64,
      };
    } catch (e) {}
  });
  if (!Object.keys(boxes).length) return null;
  return JSON.stringify({ v: 1, boxes });
}

function sealEphemeral(recipients, plaintext) {
  const pair = nacl.box.keyPair();
  return sealFor(
    recipients,
    plaintext,
    util.encodeBase64(pair.secretKey),
    util.encodeBase64(pair.publicKey)
  );
}

function openFor(envelope, userId, secretKeyB64) {
  const parsed = typeof envelope === 'string' ? JSON.parse(envelope) : envelope;
  const box = parsed && parsed.boxes ? parsed.boxes[userId] : null;
  if (!box || !box.c || !box.n || !box.from) return null;
  const opened = nacl.box.open(
    util.decodeBase64(box.c),
    util.decodeBase64(box.n),
    util.decodeBase64(box.from),
    util.decodeBase64(secretKeyB64)
  );
  if (!opened) return null;
  return util.encodeUTF8(opened);
}

// Pull this user's box out of a stored envelope. `rest` is what stays on
// the server for other recipients; null means nothing is left to store.
function takeBox(content, userId) {
  if (!isEnvelope(content)) return { mine: null, rest: null, legacy: true };
  const parsed = JSON.parse(content);
  if (!parsed.boxes[userId]) return { mine: null, rest: content, legacy: false };
  const mine = JSON.stringify({ v: 1, boxes: { [userId]: parsed.boxes[userId] } });
  delete parsed.boxes[userId];
  const rest = Object.keys(parsed.boxes).length ? JSON.stringify(parsed) : null;
  return { mine, rest, legacy: false };
}

module.exports = { isEnvelope, sealFor, sealEphemeral, openFor, takeBox };
