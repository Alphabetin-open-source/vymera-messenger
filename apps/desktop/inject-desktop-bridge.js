/* Injected into the live Vymera Web page so Windows toasts work even
 * before the local web-side notification hooks are deployed. */
(function vymeraDesktopBridge() {
  if (window.__vymeraDesktopBridgeInstalled) return;
  window.__vymeraDesktopBridgeInstalled = true;

  const desktop = window.vymeraDesktop;
  const ADDRESS = /https?:\/\/api\.vymera\.app[^\s]*/gi;
  let hiding = false;

  const hideServerUi = () => {
    if (hiding) return;
    hiding = true;
    try {
    document.documentElement.classList.add('vymera-desktop');
    const row = document.querySelector('.server-row');
    if (row) {
      row.classList.add('hidden');
      row.setAttribute('hidden', '');
      row.style.display = 'none';
    }
    const input = document.getElementById('serverInput');
    if (input) {
      input.setAttribute('aria-hidden', 'true');
      input.tabIndex = -1;
    }
    const status = document.getElementById('qrStatus');
    if (status && /server/i.test(status.textContent || '')) {
      status.textContent = 'Could not connect';
    }
    const err = document.getElementById('pairError');
    if (err && (ADDRESS.test(err.textContent || '') || /server|backend/i.test(err.textContent || ''))) {
      ADDRESS.lastIndex = 0;
      err.textContent = 'Check your internet connection and try again.';
    }
    ADDRESS.lastIndex = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const edits = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.nodeValue) continue;
      if (ADDRESS.test(node.nodeValue) || node.nodeValue.trim() === 'Server') {
        edits.push(node);
      }
      ADDRESS.lastIndex = 0;
    }
    edits.forEach((node) => {
      if (node.nodeValue.trim() === 'Server') node.nodeValue = '';
      else node.nodeValue = node.nodeValue.replace(ADDRESS, '').replace(/\s{2,}/g, ' ').trim();
      ADDRESS.lastIndex = 0;
    });
    } finally {
      hiding = false;
    }
  };

  hideServerUi();
  const hideObserver = new MutationObserver(() => hideServerUi());
  hideObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  if (!desktop || typeof desktop.notify !== 'function') return;

  const inBackground = () => {
    try {
      if (typeof desktop.isBackground === 'function' && desktop.isBackground()) return true;
    } catch (e) {}
    return document.hidden || !document.hasFocus();
  };

  const recent = new Map();
  const once = (key, fn) => {
    const now = Date.now();
    const prev = recent.get(key) || 0;
    if (now - prev < 1500) return;
    recent.set(key, now);
    fn();
  };

  const OriginalNotification = window.Notification;
  if (typeof OriginalNotification === 'function') {
    const Wrapped = function (title, options) {
      const opts = options || {};
      if (inBackground()) {
        once(String(opts.tag || title), () => {
          desktop.notify({
            kind: String(opts.tag || '').startsWith('call-') ? 'call' : 'message',
            title: title || 'Vymera',
            body: opts.body || '',
            tag: opts.tag || 'vymera',
            conversation: opts.data || null,
          });
        });
      }
      try {
        return new OriginalNotification(title, options);
      } catch (e) {
        return { close() {}, onclick: null };
      }
    };
    Wrapped.requestPermission = OriginalNotification.requestPermission
      ? OriginalNotification.requestPermission.bind(OriginalNotification)
      : () => Promise.resolve('granted');
    Object.defineProperty(Wrapped, 'permission', {
      get() { return 'granted'; },
    });
    window.Notification = Wrapped;
  }

  const raiseFromToast = (el) => {
    if (!el || !el.classList || !el.classList.contains('msg-toast')) return;
    if (!inBackground()) return;
    const title = (el.querySelector('b') && el.querySelector('b').textContent) || 'Vymera';
    const body = (el.querySelector('span') && el.querySelector('span').textContent) || 'New message';
    once('toast:' + title + ':' + body, () => {
      desktop.notify({ kind: 'message', title, body, tag: 'vymera-msg' });
    });
  };

  const raiseFromCall = () => {
    const overlay = document.getElementById('callOverlay');
    const incoming = document.getElementById('incomingActions');
    if (!overlay || overlay.classList.contains('hidden')) return;
    if (!incoming || incoming.classList.contains('hidden')) return;
    if (!inBackground()) return;
    const name = (document.getElementById('callName') && document.getElementById('callName').textContent) || 'Incoming call';
    const badge = (document.getElementById('callTypeBadge') && document.getElementById('callTypeBadge').textContent) || '';
    const video = /video/i.test(badge);
    once('call:' + name, () => {
      desktop.notify({
        kind: 'call',
        title: name,
        body: video ? 'Incoming video call' : 'Incoming voice call',
        tag: 'vymera-call',
      });
    });
  };

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === 1) raiseFromToast(node);
      });
      if (mutation.target && mutation.target.id === 'callOverlay') raiseFromCall();
      if (mutation.target && mutation.target.id === 'incomingActions') raiseFromCall();
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  if (typeof desktop.onActivate === 'function') {
    desktop.onActivate((payload) => {
      try { window.focus(); } catch (e) {}
      const conv = payload && payload.conversation;
      if (conv && conv.type && conv.id && typeof window.vymeraOpenConversation === 'function') {
        window.vymeraOpenConversation(conv.type, conv.id);
      }
    });
  }
})();
