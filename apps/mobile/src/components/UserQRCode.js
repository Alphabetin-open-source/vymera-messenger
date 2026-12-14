import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useSelector } from 'react-redux';

// Drawn on the phone. The server PNG download often fails in the release
// build, and a data-URI Image paints as an empty box on Android, so the
// code is encoded here and saved as a real file.
const UserQRCode = ({ size = 230 }) => {
  const user = useSelector((state) => state.auth.user);
  const code = user?.alphaId || user?._id || user?.id || '';
  const [uri, setUri] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    setUri(null);
    (async () => {
      try {
        if (!code) throw new Error('no id');
        const QR = require('qrcode/lib/core/qrcode');
        const { qrPngDataUri } = require('../utils/qrPng');
        const created = QR.create(`vymera://u/${code}`, { errorCorrectionLevel: 'M' });
        const dataUri = qrPngDataUri(created.modules, size);
        if (!dataUri) throw new Error('empty qr');
        const base64 = dataUri.slice(dataUri.indexOf(',') + 1);
        let next = dataUri;
        try {
          const FS = require('expo-file-system/legacy');
          if (FS.cacheDirectory && FS.writeAsStringAsync) {
            const dest = `${FS.cacheDirectory}vymera-my-qr-${attempt}.png`;
            await FS.writeAsStringAsync(dest, base64, { encoding: 'base64' });
            next = dest;
          }
        } catch (e) {
          next = dataUri;
        }
        if (live) setUri(next);
      } catch (e) {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [code, size, attempt]);

  if (!uri) {
    return (
      <View style={[styles.box, { width: size, height: size }]}>
        {failed ? (
          <>
            <Text style={styles.miss}>QR could not load</Text>
            <TouchableOpacity onPress={() => setAttempt((n) => n + 1)}>
              <Text style={styles.retry}>Tap to retry</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator color="#00A66B" />
        )}
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={{ width: size, height: size, backgroundColor: '#fff' }}
      resizeMode="contain"
    />
  );
};

const styles = StyleSheet.create({
  box: { backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  miss: { color: '#666', fontSize: 13 },
  retry: { color: '#00A66B', fontSize: 13, fontWeight: '700', marginTop: 8 },
});

export default UserQRCode;
