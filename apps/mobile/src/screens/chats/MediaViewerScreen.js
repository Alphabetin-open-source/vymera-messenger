import React from 'react';
import {
  View, StyleSheet, TouchableOpacity, Text, StatusBar,
} from 'react-native';
import { Image } from 'react-native';
import { Video } from 'expo-av';
import Icon from 'react-native-vector-icons/Ionicons';

// WhatsApp-style full-screen media viewer for tapped images/videos.
const MediaViewerScreen = ({ route, navigation }) => {
  const { uri, title, mediaType } = route.params || {};
  const isVideo = mediaType === 'video' || /\.(mp4|mov|webm|mkv)(\?|$)/i.test(uri || '');

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Icon name="arrow-back" size={26} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>{title || 'Media'}</Text>
      </View>
      {isVideo ? (
        <Video
          source={{ uri }}
          style={styles.media}
          useNativeControls
          resizeMode="contain"
          shouldPlay
        />
      ) : (
        <Image source={{ uri }} style={styles.media} resizeMode="contain" />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 40,
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  title: { color: '#fff', fontSize: 17, fontWeight: '600', marginLeft: 14, flex: 1 },
  media: { flex: 1, width: '100%' },
});

export default MediaViewerScreen;
