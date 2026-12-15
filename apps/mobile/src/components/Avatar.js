import React, { useState } from 'react';
import { View, Image, Text, StyleSheet } from 'react-native';
import { toAbsoluteUrl } from '../utils/media';

const PALETTE = [
  ['#00A66B', '#025144'],
  ['#53BDEB', '#0B4F8A'],
  ['#A855F7', '#5B21B6'],
  ['#F59E0B', '#B45309'],
  ['#EF4444', '#991B1B'],
  ['#10B981', '#047857'],
  ['#EC4899', '#9D174D'],
  ['#6366F1', '#3730A3'],
];

const pick = (name = '') => {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
};

// Professional fallback avatar: gradient circle + initial. Broken/missing
// photos degrade gracefully instead of showing a blank white circle.
const Avatar = ({ uri, name, size = 46, style }) => {
  const [failed, setFailed] = useState(false);
  const src = uri ? toAbsoluteUrl(uri) : null;
  const [c1, c2] = pick(name);
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const round = { width: size, height: size, borderRadius: size / 2 };

  return (
    <View style={[styles.base, round, { backgroundColor: c1 }, style]}>
      {src && !failed ? (
        <Image
          source={{ uri: src }}
          style={[styles.img, round]}
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={[styles.ph, round, { backgroundColor: c1 }]}>
          <Text style={[styles.txt, { fontSize: size * 0.42 }]}>{initial}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  img: { position: 'absolute', top: 0, left: 0 },
  ph: { justifyContent: 'center', alignItems: 'center' },
  txt: { color: '#fff', fontWeight: '800' },
});

export default Avatar;
