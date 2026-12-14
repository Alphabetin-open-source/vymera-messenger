/**
 * GIF search — Tenor first, then a reliable curated pack.
 * Always returns something so the picker is never empty.
 */

const TENOR_KEY = 'LIVDSRZULELA';

// Known-working Giphy CDN URLs used when Tenor is blocked / offline.
const CURATED = [
  'https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif',
  'https://media.giphy.com/media/l0MYt5jPR1QX7OutO/giphy.gif',
  'https://media.giphy.com/media/26ufdipQqU2lhNA4g/giphy.gif',
  'https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif',
  'https://media.giphy.com/media/3oEjI6SIIHBdRxXI40/giphy.gif',
  'https://media.giphy.com/media/5GoVLqeAOo6PK/giphy.gif',
  'https://media.giphy.com/media/26BRv0Thqi2eSUqTm/giphy.gif',
  'https://media.giphy.com/media/IcGkqdUmYLFGE/giphy.gif',
  'https://media.giphy.com/media/3orieUe6ejxSFxYCPb/giphy.gif',
  'https://media.giphy.com/media/l0HlvtIPzPdt2usKs/giphy.gif',
  'https://media.giphy.com/media/3o6Zt6ML6BklcajjsA/giphy.gif',
  'https://media.giphy.com/media/l0MYC0LajbaPoEADe/giphy.gif',
];

const CATEGORIES = [
  { id: 'trending', label: 'Trending', q: '' },
  { id: 'happy', label: 'Happy', q: 'happy' },
  { id: 'love', label: 'Love', q: 'love' },
  { id: 'lol', label: 'LOL', q: 'lol' },
  { id: 'ok', label: 'OK', q: 'ok' },
  { id: 'thanks', label: 'Thanks', q: 'thank you' },
  { id: 'bye', label: 'Bye', q: 'bye' },
];

const pickUrl = (item) => {
  const media = item?.media?.[0] || {};
  const formats = item?.media_formats || {};
  return (
    media?.tinygif?.url
    || media?.nanogif?.url
    || media?.gif?.url
    || media?.mediumgif?.url
    || formats?.tinygif?.url
    || formats?.nanogif?.url
    || formats?.gif?.url
    || formats?.mediumgif?.url
    || null
  );
};

const fromTenor = async (q) => {
  const path = q
    ? `https://g.tenor.com/v1/search?q=${encodeURIComponent(q)}&key=${TENOR_KEY}&limit=36&media_filter=minimal`
    : `https://g.tenor.com/v1/trending?key=${TENOR_KEY}&limit=36&media_filter=minimal`;
  const res = await fetch(path, { method: 'GET' });
  if (!res.ok) throw new Error(`tenor ${res.status}`);
  const json = await res.json();
  return (json.results || []).map(pickUrl).filter(Boolean);
};

export const gifCategories = () => CATEGORIES;

export const searchGifs = async (query = '') => {
  const q = String(query || '').trim();
  try {
    const urls = await fromTenor(q);
    if (urls.length) return urls;
  } catch (e) {
    try {
      const alt = q
        ? `https://api.tenor.com/v1/search?q=${encodeURIComponent(q)}&key=${TENOR_KEY}&limit=30`
        : `https://api.tenor.com/v1/trending?key=${TENOR_KEY}&limit=30`;
      const res = await fetch(alt);
      const json = await res.json();
      const urls = (json.results || []).map(pickUrl).filter(Boolean);
      if (urls.length) return urls;
    } catch (e2) {}
  }
  if (!q) return CURATED;
  // Soft filter curated pack so search never looks blank.
  const needle = q.toLowerCase();
  const keyed = CURATED.filter((u) => u.toLowerCase().includes(needle.slice(0, 3)));
  return keyed.length ? keyed : CURATED;
};
