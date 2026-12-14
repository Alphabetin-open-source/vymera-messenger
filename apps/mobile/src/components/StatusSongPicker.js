import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { BUILTIN_SONGS, SONG_CATEGORIES, filterSongs } from '../utils/statusSongs';
import { playStatusTune, stopStatusTune } from '../utils/statusAudio';
import { fetchStatusSongs } from '../services/statusService';
import { uploadMedia } from '../services/mediaService';

/**
 * WhatsApp-style status music picker: searchable catalog + phone files.
 * Only one tune previews at a time — starting another stops the previous.
 */
const StatusSongPicker = ({ visible, onClose, onSelect }) => {
  const [tab, setTab] = useState('catalog');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [songs, setSongs] = useState(BUILTIN_SONGS);
  const [loading, setLoading] = useState(false);
  const [previewId, setPreviewId] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) {
      stopStatusTune();
      setPreviewId(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const remote = await fetchStatusSongs(query);
        if (!cancelled && Array.isArray(remote?.songs) && remote.songs.length) {
          setSongs(remote.songs);
        } else if (!cancelled) {
          setSongs(BUILTIN_SONGS);
        }
      } catch (e) {
        if (!cancelled) setSongs(BUILTIN_SONGS);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      stopStatusTune();
      setPreviewId(null);
    };
  }, [visible]);

  // Re-fetch when user searches (server may have live Hindi/Punjabi catalog).
  useEffect(() => {
    if (!visible || tab !== 'catalog') return undefined;
    const t = setTimeout(async () => {
      try {
        const remote = await fetchStatusSongs(query);
        if (Array.isArray(remote?.songs) && remote.songs.length) setSongs(remote.songs);
      } catch (e) {}
    }, 400);
    return () => clearTimeout(t);
  }, [query, visible, tab]);

  const playPreview = async (song) => {
    try {
      if (previewId === song.id) {
        await stopStatusTune();
        setPreviewId(null);
        return;
      }
      // Exclusive: starting this tune stops whatever was playing.
      setPreviewId(song.id);
      const sound = await playStatusTune(song.url, {
        loop: false,
        onFinished: () => setPreviewId((id) => (id === song.id ? null : id)),
      });
      // Another tap may have started a newer tune while we were loading.
      if (!sound) {
        setPreviewId((id) => (id === song.id ? null : id));
      }
    } catch (e) {
      setPreviewId((id) => (id === song.id ? null : id));
    }
  };

  const chooseSong = async (song) => {
    await stopStatusTune();
    setPreviewId(null);
    onSelect?.({ url: song.url, name: `${song.title} · ${song.artist}`, id: song.id });
    onClose?.();
  };

  const pickFromPhone = async () => {
    try {
      setBusy(true);
      await stopStatusTune();
      setPreviewId(null);
      const result = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets?.[0] || result;
      if (!file?.uri) return;
      const uploaded = await uploadMedia({
        uri: file.uri,
        type: file.mimeType || 'audio/mpeg',
        name: file.name || `song-${Date.now()}.mp3`,
      });
      const url = uploaded.url || uploaded.mediaUrl;
      if (!url) throw new Error('Upload failed');
      onSelect?.({ url, name: file.name || 'Song', id: `file-${Date.now()}` });
      onClose?.();
    } catch (e) {
      Alert.alert('Add music', e?.message || 'Could not attach that song file.');
    } finally {
      setBusy(false);
    }
  };

  const list = useMemo(
    () => filterSongs(songs, { category, query }),
    [songs, category, query]
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={async () => {
      await stopStatusTune();
      setPreviewId(null);
      onClose?.();
    }}
    >
      <View style={styles.screen}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={async () => {
              await stopStatusTune();
              setPreviewId(null);
              onClose?.();
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Icon name="close" size={26} color="#111B21" />
          </TouchableOpacity>
          <Text style={styles.title}>Add music</Text>
          <View style={{ width: 26 }} />
        </View>

        <View style={styles.tabs}>
          <TouchableOpacity
            style={[styles.tab, tab === 'catalog' && styles.tabOn]}
            onPress={() => setTab('catalog')}
          >
            <Text style={[styles.tabText, tab === 'catalog' && styles.tabTextOn]}>Songs & tunes</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, tab === 'files' && styles.tabOn]}
            onPress={() => setTab('files')}
          >
            <Text style={[styles.tabText, tab === 'files' && styles.tabTextOn]}>My files</Text>
          </TouchableOpacity>
        </View>

        {tab === 'catalog' ? (
          <>
            <View style={styles.searchBox}>
              <Icon name="search" size={18} color="#667781" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search Hindi / Punjabi songs or tunes…"
                placeholderTextColor="#8696A0"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
              />
              {!!query && (
                <TouchableOpacity onPress={() => setQuery('')}>
                  <Icon name="close-circle" size={18} color="#8696A0" />
                </TouchableOpacity>
              )}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {SONG_CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.chip, category === c.id && styles.chipOn]}
                  onPress={() => setCategory(c.id)}
                >
                  <Text style={[styles.chipText, category === c.id && styles.chipTextOn]}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {loading ? (
              <ActivityIndicator style={{ marginTop: 40 }} color="#00A66B" />
            ) : (
              <FlatList
                data={list}
                keyExtractor={(s) => String(s.id)}
                contentContainerStyle={{ paddingBottom: 40 }}
                ListEmptyComponent={
                  <Text style={styles.empty}>No songs match. Try another category or My files.</Text>
                }
                renderItem={({ item }) => {
                  const playing = previewId === item.id;
                  return (
                    <TouchableOpacity style={styles.row} onPress={() => chooseSong(item)} activeOpacity={0.75}>
                      <View style={[styles.art, item.category === 'hindi' && styles.artHindi, item.category === 'punjabi' && styles.artPunjabi]}>
                        <Icon name="musical-notes" size={22} color="#fff" />
                      </View>
                      <View style={styles.meta}>
                        <Text style={styles.songTitle} numberOfLines={1}>{item.title}</Text>
                        <Text style={styles.songArtist} numberOfLines={1}>
                          {item.artist}
                          {item.lang || item.category ? ` · ${item.lang || item.category}` : ''}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.playBtn}
                        onPress={() => playPreview(item)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Icon name={playing ? 'pause-circle' : 'play-circle'} size={34} color="#00A66B" />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </>
        ) : (
          <View style={styles.filesPane}>
            <Text style={styles.filesHint}>
              Attach any song file from this phone (MP3 / M4A / WAV). Same as WhatsApp “from device”.
            </Text>
            <TouchableOpacity style={styles.filesBtn} onPress={pickFromPhone} disabled={busy}>
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Icon name="folder-open" size={22} color="#fff" />
                  <Text style={styles.filesBtnText}>Choose song file</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff', paddingTop: 48 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  title: { fontSize: 18, fontWeight: '800', color: '#111B21' },
  tabs: {
    flexDirection: 'row',
    marginHorizontal: 16,
    backgroundColor: '#F0F2F5',
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
  },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabOn: { backgroundColor: '#fff', elevation: 1 },
  tabText: { color: '#667781', fontWeight: '700' },
  tabTextOn: { color: '#111B21' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    backgroundColor: '#F0F2F5',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 12, paddingHorizontal: 8, color: '#111B21', fontSize: 15 },
  chips: { paddingHorizontal: 12, paddingBottom: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#F0F2F5',
    marginHorizontal: 4,
  },
  chipOn: { backgroundColor: '#E7F8EF' },
  chipText: { color: '#54656F', fontWeight: '700', fontSize: 13 },
  chipTextOn: { color: '#00A66B' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E9EDEF',
  },
  art: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#075E54',
    alignItems: 'center',
    justifyContent: 'center',
  },
  artHindi: { backgroundColor: '#C62828' },
  artPunjabi: { backgroundColor: '#F9A825' },
  meta: { flex: 1, marginHorizontal: 12 },
  songTitle: { fontSize: 16, fontWeight: '700', color: '#111B21' },
  songArtist: { fontSize: 13, color: '#667781', marginTop: 2, textTransform: 'capitalize' },
  playBtn: { paddingLeft: 4 },
  empty: { textAlign: 'center', color: '#8696A0', marginTop: 40, fontSize: 15, paddingHorizontal: 24 },
  filesPane: { padding: 24, alignItems: 'center' },
  filesHint: { color: '#667781', textAlign: 'center', marginBottom: 24, lineHeight: 20 },
  filesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#00A66B',
    borderRadius: 28,
    paddingHorizontal: 22,
    paddingVertical: 14,
  },
  filesBtnText: { color: '#fff', fontWeight: '800', marginLeft: 10, fontSize: 15 },
});

export default StatusSongPicker;
