/* Browser E2EE helpers (tweetnacl) — mirrors mobile/src/utils/e2ee.js
 * Web NEVER generates its own keypair. Keys must come from the phone
 * (QR link or Linked Devices → Unlock messages on computer). A locally
 * generated pair cannot open boxes sealed for the phone's public key. */
(function (global) {
  const LS_KEY = 'vymera_e2ee_v1';
  const LS_SOURCE = 'vymera_e2ee_source';

  function naclReady() {
    return !!(global.nacl && global.nacl.util);
  }

  function loadKeys() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      const k = JSON.parse(raw);
      if (!k?.publicKey || !k?.secretKey) return null;
      // Drop legacy browser-generated keys — they only showed "Encrypted message".
      if (localStorage.getItem(LS_SOURCE) !== 'phone') {
        clearKeys();
        return null;
      }
      return k;
    } catch (e) {}
    return null;
  }

  function saveKeys(keys) {
    if (!keys?.publicKey || !keys?.secretKey) return;
    localStorage.setItem(LS_KEY, JSON.stringify({
      publicKey: keys.publicKey,
      secretKey: keys.secretKey,
    }));
    localStorage.setItem(LS_SOURCE, 'phone');
  }

  function clearKeys() {
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    try { localStorage.removeItem(LS_SOURCE); } catch (e) {}
  }

  function isEnvelope(content) {
    return typeof content === 'string'
      && content.indexOf('"boxes"') !== -1
      && content.indexOf('"v":1') !== -1;
  }

  /** Web only uses phone-synced keys — never mint a new pair here. */
  function ensureKeys() {
    return loadKeys();
  }

  function encryptFor(recipients, plaintext) {
    if (!naclReady()) return null;
    const keys = loadKeys();
    if (!keys) return null;
    const secretKey = nacl.util.decodeBase64(keys.secretKey);
    const message = nacl.util.decodeUTF8(String(plaintext));
    const boxes = {};
    (recipients || []).forEach((r) => {
      if (!r?.id || !r.publicKey) return;
      const nonce = nacl.randomBytes(nacl.box.nonceLength);
      const boxed = nacl.box(
        message,
        nonce,
        nacl.util.decodeBase64(r.publicKey),
        secretKey
      );
      if (!boxed) return;
      boxes[r.id] = {
        n: nacl.util.encodeBase64(nonce),
        c: nacl.util.encodeBase64(boxed),
        from: keys.publicKey,
      };
    });
    if (!Object.keys(boxes).length) return null;
    return JSON.stringify({ v: 1, boxes });
  }

  function decryptEnvelope(content, myId) {
    if (!naclReady() || !myId) return null;
    const keys = loadKeys();
    if (!keys) return null;
    let parsed;
    try { parsed = JSON.parse(content); } catch (e) { return null; }
    const boxes = parsed?.boxes || {};
    // Prefer exact id; also try string/number variants from older clients.
    const candidates = [myId, String(myId)];
    let box = null;
    for (const id of candidates) {
      if (boxes[id]) { box = boxes[id]; break; }
    }
    if (!box) {
      const keysIds = Object.keys(boxes);
      if (keysIds.length === 1) box = boxes[keysIds[0]];
      else if (keysIds.length) {
        // Pick any box we can open with our secret (self + peer boxes).
        for (const id of keysIds) {
          const b = boxes[id];
          if (!b?.c || !b?.n || !b?.from) continue;
          try {
            const opened = nacl.box.open(
              nacl.util.decodeBase64(b.c),
              nacl.util.decodeBase64(b.n),
              nacl.util.decodeBase64(b.from),
              nacl.util.decodeBase64(keys.secretKey)
            );
            if (opened) return nacl.util.encodeUTF8(opened);
          } catch (e) {}
        }
        return null;
      }
    }
    if (!box?.c || !box?.n || !box?.from) return null;
    const opened = nacl.box.open(
      nacl.util.decodeBase64(box.c),
      nacl.util.decodeBase64(box.n),
      nacl.util.decodeBase64(box.from),
      nacl.util.decodeBase64(keys.secretKey)
    );
    if (!opened) return null;
    return nacl.util.encodeUTF8(opened);
  }

  function openMessage(message, myId) {
    if (!message || !isEnvelope(message.content)) return message;
    const text = decryptEnvelope(message.content, myId);
    if (text == null) {
      return { ...message, content: '🔒 Encrypted message', locked: true };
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
          locked: false,
        };
      }
    } catch (e) {}
    return { ...message, content: text, locked: false };
  }

  function previewOf(m) {
    if (!m) return '';
    if (m.locked || isEnvelope(m.content)) return '🔒 Message';
    if (m.messageType === 'call') return '📞 Call';
    if (m.messageType && m.messageType !== 'text') {
      const icons = { image: '📷 Photo', video: '🎬 Video', audio: '🎤 Voice', document: '📄 File', location: '📍 Location' };
      return icons[m.messageType] || `📎 ${m.messageType}`;
    }
    const t = String(m.content || '').trim();
    if (isEnvelope(t)) return '🔒 Message';
    return t.length > 80 ? `${t.slice(0, 80)}…` : t;
  }

  global.VymeraE2EE = {
    loadKeys,
    saveKeys,
    clearKeys,
    ensureKeys,
    isEnvelope,
    encryptFor,
    openMessage,
    previewOf,
    hasKeys: () => !!loadKeys(),
    fromPhone: () => localStorage.getItem(LS_SOURCE) === 'phone',
  };
})(window);
