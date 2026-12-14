import { API_URLS } from '../services/api';

// Media URLs from the server are usually relative (/uploads/xyz.pdf).
// Convert them to absolute URLs so they can be opened/downloaded.
const SERVER_ORIGIN = API_URLS[0].replace(/\/api\/?$/, '');

export const toAbsoluteUrl = (url) => {
  if (!url) return url;
  if (
    url.startsWith('file:') ||
    url.startsWith('content:') ||
    url.startsWith('data:') ||
    url.startsWith('ph:') ||
    url.startsWith('assets-library:')
  ) {
    return url;
  }
  try {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const parsed = new URL(url);
      if (parsed.pathname.startsWith('/uploads')) {
        return `${SERVER_ORIGIN}${parsed.pathname}`;
      }
      return url;
    }
  } catch (e) {}
  if (url.startsWith('/')) return `${SERVER_ORIGIN}${url}`;
  return url;
};

export const mapSnapshotUrl = (lat, lng) => {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  return `https://staticmap.openstreetmap.de/staticmap.php?center=${la},${ln}&zoom=16&size=640x320&markers=${la},${ln},red-pushpin`;
};

export const osmTileUrls = (lat, lng, zoom = 15) => {
  const la = Number(lat);
  const ln = Number(lng);
  const n = 2 ** zoom;
  const x = Math.floor(((ln + 180) / 360) * n);
  const latRad = (la * Math.PI) / 180;
  const y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  return [-1, 0, 1].map((dx) => `https://tile.openstreetmap.org/${zoom}/${x + dx}/${y}.png`);
};
