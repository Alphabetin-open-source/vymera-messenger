// Tiny QR -> PNG encoder. React Native has no canvas, and a grid of
// hundreds of Views paints blank on Android. One PNG Image always shows.

const crc32 = (bytes) => {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
};

const adler32 = (data) => {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
};

const zlibStore = (data) => {
  const out = [0x78, 0x01];
  let i = 0;
  while (i < data.length) {
    const n = Math.min(65535, data.length - i);
    const last = i + n >= data.length;
    out.push(last ? 1 : 0, n & 255, (n >> 8) & 255, (~n) & 255, ((~n) >> 8) & 255);
    for (let j = 0; j < n; j++) out.push(data[i + j]);
    i += n;
  }
  const sum = adler32(data);
  out.push((sum >>> 24) & 255, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255);
  return out;
};

const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

const chunk = (type, data) => {
  const typeBytes = Array.from(type).map((c) => c.charCodeAt(0));
  const body = typeBytes.concat(data);
  const crc = crc32(body);
  return u32(data.length).concat(body, u32(crc));
};

const toBase64 = (bytes) => {
  const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += table[(n >> 18) & 63] + table[(n >> 12) & 63];
    out += i + 1 < bytes.length ? table[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? table[n & 63] : '=';
  }
  return out;
};

const bitAt = (modules, row, col) => {
  if (!modules) return false;
  if (typeof modules.get === 'function') return !!modules.get(row, col);
  const data = modules.data;
  if (!data) return false;
  return !!data[row * modules.size + col];
};

const qrPngDataUri = (modules, pixelSize = 230) => {
  if (!modules || !modules.size) return null;
  const quiet = 4;
  const cells = modules.size + quiet * 2;
  const scale = Math.max(2, Math.floor(pixelSize / cells));
  const dim = cells * scale;
  const raw = new Uint8Array((dim * 3 + 1) * dim);
  let p = 0;
  for (let y = 0; y < dim; y++) {
    raw[p++] = 0;
    const row = Math.floor(y / scale) - quiet;
    for (let x = 0; x < dim; x++) {
      const col = Math.floor(x / scale) - quiet;
      const dark = row >= 0 && col >= 0 && row < modules.size && col < modules.size && bitAt(modules, row, col);
      const v = dark ? 17 : 255;
      raw[p++] = v;
      raw[p++] = v;
      raw[p++] = v;
    }
  }
  const ihdr = u32(dim).concat(u32(dim), [8, 2, 0, 0, 0]);
  const png = [137, 80, 78, 71, 13, 10, 26, 10]
    .concat(chunk('IHDR', ihdr))
    .concat(chunk('IDAT', zlibStore(raw)))
    .concat(chunk('IEND', []));
  return `data:image/png;base64,${toBase64(png)}`;
};

module.exports = { qrPngDataUri };
