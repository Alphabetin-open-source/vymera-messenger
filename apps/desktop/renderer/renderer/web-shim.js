/* Browser shim: in Electron, preload.js exposes window.vymera.makeQr
 * via IPC. In a plain web browser there is no IPC, so we polyfill it
 * by asking the backend to render the QR as a PNG. */
if (!window.vymera) {
  window.vymera = {
    makeQr: function (text) {
      var server = (/^(localhost|127\.0\.0\.1)(:|$)/.test(location.hostname))
        ? (localStorage.getItem('vymera_server') || 'https://api.vymera.app')
        : location.origin;
      var url = server + '/api/pairing/qr.png?text=' + encodeURIComponent(text);
      return fetch(url).then(function (res) {
        if (!res.ok) throw new Error('QR render failed');
        return url;
      });
    },
  };
}
