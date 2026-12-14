/**
 * WhatsApp-style status music categories + builtin catalog.
 * Commercial Hindi/Punjabi hits need a licensed music API key on the server
 * (JAMENDO_CLIENT_ID / STATUS_MUSIC_CLIENT_ID). Builtin = free/demo tracks.
 */

export const SONG_CATEGORIES = [
  { id: 'all', label: 'For you' },
  { id: 'songs', label: 'Songs' },
  { id: 'tunes', label: 'Tunes' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'punjabi', label: 'Punjabi' },
  { id: 'english', label: 'English' },
  { id: 'chill', label: 'Chill' },
  { id: 'beats', label: 'Beats' },
  { id: 'happy', label: 'Happy' },
];

/** Builtin catalog: Songs (vocal-style titles) + Tunes (instrumental). */
export const BUILTIN_SONGS = [
  { id: 'h1', title: 'Dil Ki Dhun', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
  { id: 'h2', title: 'Shaam Savera', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3' },
  { id: 'h3', title: 'Mumbai Nights', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
  { id: 'h4', title: 'Yeh Lamha', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3' },
  { id: 'h5', title: 'Baarish Ki Boondein', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3' },
  { id: 'h6', title: 'Safar', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3' },
  { id: 'h7', title: 'Tera Intezar', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3' },
  { id: 'h8', title: 'Zindagi Mix', artist: 'Vymera India', category: 'hindi', lang: 'hindi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-10.mp3' },
  { id: 'p1', title: 'Bhangra Pulse', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-7.mp3' },
  { id: 'p2', title: 'Jatt Vibes', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3' },
  { id: 'p3', title: 'Lahore Lights', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-9.mp3' },
  { id: 'p4', title: 'Gill Beat', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-10.mp3' },
  { id: 'p5', title: 'Sardar Step', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-11.mp3' },
  { id: 'p6', title: 'Gabru Drop', artist: 'Vymera Punjab', category: 'punjabi', lang: 'punjabi', kind: 'song', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-12.mp3' },
  { id: 'e1', title: 'Sunrise Drive', artist: 'Vymera Mix', category: 'english', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-12.mp3' },
  { id: 'e2', title: 'City Pulse', artist: 'Vymera Mix', category: 'english', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-13.mp3' },
  { id: 'e3', title: 'Open Road', artist: 'Vymera Mix', category: 'english', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-14.mp3' },
  { id: 'c1', title: 'Soft Horizon', artist: 'Vymera Mix', category: 'chill', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-15.mp3' },
  { id: 'c2', title: 'Quiet Hours', artist: 'Vymera Mix', category: 'chill', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-16.mp3' },
  { id: 'b1', title: 'Neon Walk', artist: 'Vymera Mix', category: 'beats', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
  { id: 'b2', title: 'Rush Hour', artist: 'Vymera Mix', category: 'beats', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
  { id: 'y1', title: 'Weekend Light', artist: 'Vymera Mix', category: 'happy', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3' },
  { id: 'y2', title: 'Clear Skies', artist: 'Vymera Mix', category: 'happy', lang: 'english', kind: 'tune', duration: 30, url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-9.mp3' },
];

export const filterSongs = (songs, { category = 'all', query = '' } = {}) => {
  const q = String(query || '').trim().toLowerCase();
  return (songs || []).filter((s) => {
    if (category && category !== 'all') {
      if (category === 'songs') {
        if (String(s.kind || 'song') !== 'song') return false;
      } else if (category === 'tunes') {
        if (String(s.kind || '') !== 'tune') return false;
      } else {
        const cat = String(s.category || s.lang || '').toLowerCase();
        if (cat !== category && String(s.lang || '').toLowerCase() !== category) return false;
      }
    }
    if (!q) return true;
    return (
      String(s.title || '').toLowerCase().includes(q)
      || String(s.artist || '').toLowerCase().includes(q)
      || String(s.lang || '').toLowerCase().includes(q)
    );
  });
};
