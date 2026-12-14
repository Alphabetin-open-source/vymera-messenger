import React, { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, Alert, FlatList,
  ActivityIndicator, Switch, Modal, ScrollView, KeyboardAvoidingView, Platform, Share,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import Icon from 'react-native-vector-icons/Ionicons';
import {
  addVaultDoc, listVaultDocs, openVaultDoc, removeVaultDoc, updateVaultDoc,
  toggleVaultFavorite, VAULT_CATEGORIES, iconForDoc, colorForDoc,
  vaultExpirySoon, vaultExpired, pullVaultFromCloud, pushVaultToCloud,
} from '../../utils/documentVault';
import {
  hasVaultPin, setVaultPin, verifyVaultPin, changeVaultPin,
  isVaultSessionOpen, lockVaultSession, getBiometricEnabled, setBiometricEnabled,
  biometricAvailable, unlockWithBiometric, listVaultNotes, saveVaultNote, removeVaultNote,
} from '../../utils/vaultSecure';

const VaultScreen = () => {
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('docs');
  const [docs, setDocs] = useState([]);
  const [notes, setNotes] = useState([]);
  const [category, setCategory] = useState('id');
  const [filterCat, setFilterCat] = useState('all');
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [bioOn, setBioOn] = useState(false);
  const [bioOk, setBioOk] = useState(false);
  const [noteModal, setNoteModal] = useState(false);
  const [editingNote, setEditingNote] = useState(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [changeOpen, setChangeOpen] = useState(false);
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [detailDoc, setDetailDoc] = useState(null);
  const [expiryInput, setExpiryInput] = useState('');

  const refreshVault = useCallback(async () => {
    try { await pullVaultFromCloud(); } catch (e) {}
    setDocs(await listVaultDocs());
    setNotes(await listVaultNotes());
  }, []);

  useFocusEffect(useCallback(() => {
    let live = true;
    (async () => {
      const exists = await hasVaultPin();
      const session = await isVaultSessionOpen();
      const canBio = await biometricAvailable();
      const bio = await getBiometricEnabled();
      if (!live) return;
      setHasPin(exists);
      setBioOk(canBio);
      setBioOn(bio);
      setUnlocked(exists && session);
      setReady(true);
      if (exists && session) refreshVault();
      if (exists && !session && bio && canBio) {
        const ok = await unlockWithBiometric();
        if (ok && live) {
          setUnlocked(true);
          refreshVault();
        }
      }
    })();
    return () => { live = false; };
  }, [refreshVault]));

  const visibleDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (docs || []).filter((d) => {
      if (favoritesOnly && !d.favorite) return false;
      if (filterCat !== 'all' && (d.category || 'other') !== filterCat) return false;
      if (!q) return true;
      return `${d.label} ${d.name} ${d.category}`.toLowerCase().includes(q);
    });
  }, [docs, query, filterCat, favoritesOnly]);

  const createPin = async () => {
    try {
      setBusy(true);
      if (pin !== pin2) throw new Error('M-PINs do not match.');
      await setVaultPin(pin);
      setHasPin(true);
      setUnlocked(true);
      setPin('');
      setPin2('');
      await refreshVault();
    } catch (e) {
      Alert.alert('Vault', e.message || 'Could not set M-PIN.');
    } finally {
      setBusy(false);
    }
  };

  const unlock = async () => {
    setBusy(true);
    try {
      const ok = await verifyVaultPin(pin);
      if (!ok) {
        Alert.alert('Vault', 'Incorrect M-PIN.');
        return;
      }
      setUnlocked(true);
      setPin('');
      await refreshVault();
    } finally {
      setBusy(false);
    }
  };

  const pickDoc = async () => {
    if (busy) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
        type: '*/*',
      });
      if (result.canceled || result.type === 'cancel') return;
      const file = result.assets?.[0] || result;
      if (!file?.uri) throw new Error('No file selected.');
      setBusy(true);
      await addVaultDoc({
        uri: file.uri,
        name: file.name || `document-${Date.now()}`,
        mime: file.mimeType || file.mime || 'application/octet-stream',
        label: file.name || 'Document',
        category,
      });
      await refreshVault();
      Alert.alert('Vault', 'Document locked in your vault.');
    } catch (e) {
      const msg = e?.message || String(e) || 'Could not save that document.';
      // Native OOM used to kill the app; chunked encrypt should avoid that.
      Alert.alert('Vault', msg.includes('too large') ? msg : `Could not save that document. ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const openDoc = async (item) => {
    setBusy(true);
    try {
      const uri = await openVaultDoc(item);
      if (await Sharing.isAvailableAsync()) {
        // Share only the decrypted document file — no extra links.
        await Sharing.shareAsync(uri, {
          mimeType: item.mime || 'application/octet-stream',
          dialogTitle: item.label || item.name || 'Share document',
          UTI: item.mime || undefined,
        });
      } else {
        Alert.alert('Opened', item.name);
      }
    } catch (e) {
      Alert.alert('Vault', e.message || 'Could not open that document.');
    } finally {
      setBusy(false);
    }
  };

  const saveDocToPhone = async (item) => {
    setBusy(true);
    try {
      const uri = await openVaultDoc(item);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: item.mime || 'application/octet-stream',
          dialogTitle: 'Save document',
        });
      } else {
        Alert.alert('Vault', `Saved temporarily at ${uri}`);
      }
    } catch (e) {
      Alert.alert('Vault', e.message || 'Could not export that document.');
    } finally {
      setBusy(false);
    }
  };

  const shareNoteOnly = async (note) => {
    const body = `${note?.title || 'Note'}\n\n${note?.body || ''}`.trim();
    if (!body) {
      Alert.alert('Note', 'This note is empty.');
      return;
    }
    try {
      // Share note text only — no vault links or file paths.
      await Share.share({
        title: note?.title || 'Private note',
        message: body,
      });
    } catch (e) {
      Alert.alert('Note', 'Could not open the share sheet.');
    }
  };

  const openNoteEditor = (note = null) => {
    setEditingNote(note);
    setNoteTitle(note?.title || '');
    setNoteBody(note?.body || '');
    setNoteModal(true);
  };

  const saveNote = async () => {
    if (!noteTitle.trim() && !noteBody.trim()) {
      Alert.alert('Notes', 'Add a title or some text.');
      return;
    }
    try {
      await saveVaultNote({
        id: editingNote?.id,
        title: noteTitle.trim() || 'Note',
        body: noteBody,
      });
      setNoteModal(false);
      setEditingNote(null);
      setNoteTitle('');
      setNoteBody('');
      await refreshVault();
    } catch (e) {
      Alert.alert('Notes', e.message || 'Could not save that note.');
    }
  };

  if (!ready) {
    return <View style={styles.center}><ActivityIndicator color="#00A66B" /></View>;
  }

  if (!hasPin) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={{ padding: 20 }}>
        <View style={styles.heroIcon}><Icon name="shield-checkmark" size={40} color="#00A66B" /></View>
        <Text style={styles.hero}>Document Vault</Text>
        <Text style={styles.note}>
          Store ID cards, bank papers, medical reports and private notes. Files are encrypted on this phone; a locked copy syncs to your Vymera account so they stay safe if you change devices.
        </Text>
        <TextInput style={styles.input} value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry maxLength={6} placeholder="New M-PIN (4–6 digits)" placeholderTextColor="#8696A0" />
        <TextInput style={styles.input} value={pin2} onChangeText={setPin2} keyboardType="number-pad" secureTextEntry maxLength={6} placeholder="Confirm M-PIN" placeholderTextColor="#8696A0" />
        <TouchableOpacity style={styles.primary} onPress={createPin} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Create M-PIN</Text>}
        </TouchableOpacity>
      </ScrollView>
    );
  }

  if (!unlocked) {
    return (
      <View style={[styles.page, { padding: 20, justifyContent: 'center' }]}>
        <View style={styles.heroIcon}><Icon name="lock-closed" size={36} color="#075E54" /></View>
        <Text style={styles.hero}>Unlock Vault</Text>
        <TextInput style={styles.input} value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry maxLength={6} placeholder="Enter M-PIN" placeholderTextColor="#8696A0" />
        <TouchableOpacity style={styles.primary} onPress={unlock} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Unlock</Text>}
        </TouchableOpacity>
        {bioOn && bioOk && (
          <TouchableOpacity style={styles.secondary} onPress={async () => {
            if (await unlockWithBiometric()) { setUnlocked(true); refreshVault(); }
          }}>
            <Icon name="finger-print" size={20} color="#00A66B" />
            <Text style={styles.secondaryText}>Use biometrics</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <View style={styles.page}>
      <View style={styles.tabs}>
        {[
          { id: 'docs', label: 'Documents' },
          { id: 'notes', label: 'Notes' },
          { id: 'security', label: 'Security' },
        ].map((t) => (
          <TouchableOpacity key={t.id} style={[styles.tab, tab === t.id && styles.tabOn]} onPress={() => setTab(t.id)}>
            <Text style={[styles.tabText, tab === t.id && styles.tabTextOn]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === 'docs' && (
        <>
          <View style={styles.searchWrap}>
            <Icon name="search" size={18} color="#667781" />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search documents"
              placeholderTextColor="#8696A0"
            />
            <TouchableOpacity onPress={() => setFavoritesOnly((v) => !v)}>
              <Icon name={favoritesOnly ? 'star' : 'star-outline'} size={20} color={favoritesOnly ? '#F5A623' : '#8696A0'} />
            </TouchableOpacity>
          </View>

          <Text style={styles.section}>Filter / upload category</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
            <TouchableOpacity
              style={[styles.chip, filterCat === 'all' && styles.chipOn]}
              onPress={() => setFilterCat('all')}
            >
              <Text style={[styles.chipText, filterCat === 'all' && styles.chipTextOn]}>All</Text>
            </TouchableOpacity>
            {VAULT_CATEGORIES.map((c) => (
              <TouchableOpacity
                key={c.id}
                style={[styles.chip, (filterCat === c.id || category === c.id) && { backgroundColor: c.color }]}
                onPress={() => {
                  setFilterCat(c.id);
                  setCategory(c.id);
                }}
              >
                <Icon
                  name={c.icon}
                  size={14}
                  color={(filterCat === c.id || category === c.id) ? '#fff' : c.color}
                  style={{ marginRight: 4 }}
                />
                <Text style={[styles.chipText, (filterCat === c.id || category === c.id) && styles.chipTextOn]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <Text style={styles.hint}>
            Tap a category once — it filters the list and sets the folder for the next upload. Files stay encrypted on this phone only.
          </Text>

          <TouchableOpacity style={styles.addBtn} onPress={pickDoc} disabled={busy}>
            {busy ? <ActivityIndicator color="#00A66B" /> : (
              <>
                <Icon name="cloud-upload-outline" size={18} color="#00A66B" />
                <Text style={styles.addText}>Add document</Text>
              </>
            )}
          </TouchableOpacity>

          <FlatList
            data={visibleDocs}
            keyExtractor={(d) => d.id}
            contentContainerStyle={{ paddingBottom: 40 }}
            ListEmptyComponent={(
              <View style={styles.emptyBox}>
                <Icon name="folder-open-outline" size={56} color="#CFD8DC" />
                <Text style={styles.empty}>No documents yet</Text>
                <Text style={styles.emptySub}>Add Aadhaar, PAN, certificates or PDFs. Encrypted here and synced so a new phone can restore them.</Text>
              </View>
            )}
            renderItem={({ item }) => {
              const color = colorForDoc(item);
              const expired = vaultExpired(item);
              const soon = vaultExpirySoon(item);
              return (
                <TouchableOpacity
                  style={styles.card}
                  onPress={() => {
                    setDetailDoc(item);
                    setExpiryInput(item.expiresAt ? String(item.expiresAt).slice(0, 10) : '');
                  }}
                  onLongPress={() => Alert.alert(item.label, null, [
                    { text: 'Open / Share', onPress: () => openDoc(item) },
                    { text: item.favorite ? 'Unfavorite' : 'Favorite', onPress: async () => { await toggleVaultFavorite(item.id); refreshVault(); } },
                    { text: 'Remove', style: 'destructive', onPress: async () => { await removeVaultDoc(item.id); refreshVault(); } },
                    { text: 'Cancel', style: 'cancel' },
                  ])}
                >
                  <View style={[styles.cardIcon, { backgroundColor: `${color}22` }]}>
                    <Icon name={iconForDoc(item)} size={24} color={color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>{item.label}</Text>
                    <Text style={styles.sub} numberOfLines={1}>{item.name}</Text>
                    {(expired || soon) && (
                      <Text style={[styles.badge, expired && { color: '#C62828' }]}>
                        {expired ? 'Expired' : 'Expires soon'}
                      </Text>
                    )}
                  </View>
                  {!!item.favorite && <Icon name="star" size={16} color="#F5A623" style={{ marginRight: 8 }} />}
                  <Icon name="chevron-forward" size={18} color="#8696A0" />
                </TouchableOpacity>
              );
            }}
          />
        </>
      )}

      {tab === 'notes' && (
        <>
          <TouchableOpacity style={styles.addBtn} onPress={() => openNoteEditor(null)}>
            <Icon name="create-outline" size={18} color="#00A66B" />
            <Text style={styles.addText}>Add private note</Text>
          </TouchableOpacity>
          <FlatList
            data={notes}
            keyExtractor={(n) => n.id}
            ListEmptyComponent={(
              <View style={styles.emptyBox}>
                <Icon name="document-text-outline" size={56} color="#CFD8DC" />
                <Text style={styles.empty}>No private notes</Text>
                <Text style={styles.emptySub}>Keep PINs, reminders or account numbers only on this phone.</Text>
              </View>
            )}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.card}
                onPress={() => openNoteEditor(item)}
                onLongPress={() => Alert.alert(item.title || 'Note', null, [
                  { text: 'Share note text', onPress: () => shareNoteOnly(item) },
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: async () => { await removeVaultNote(item.id); refreshVault(); } },
                ])}
              >
                <View style={[styles.cardIcon, { backgroundColor: '#E8F5E9' }]}>
                  <Icon name="document-text-outline" size={22} color="#2E7D32" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.title}</Text>
                  <Text style={styles.sub} numberOfLines={2}>{item.body || 'Empty note'}</Text>
                </View>
                <Icon name="chevron-forward" size={18} color="#8696A0" />
              </TouchableOpacity>
            )}
          />
        </>
      )}

      {tab === 'security' && (
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          <View style={styles.secureRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>Biometric unlock</Text>
              <Text style={styles.sub}>{bioOk ? 'Fingerprint / face unlock' : 'Not available on this phone'}</Text>
            </View>
            <Switch
              value={bioOn}
              disabled={!bioOk}
              onValueChange={async (value) => {
                if (value) {
                  const LocalAuthentication = require('expo-local-authentication');
                  const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Enable biometric vault unlock' });
                  if (!result.success) return;
                }
                await setBiometricEnabled(value);
                setBioOn(value);
              }}
              trackColor={{ false: '#767577', true: '#00A66B' }}
            />
          </View>
          <TouchableOpacity style={styles.addBtn} onPress={() => setChangeOpen(true)}>
            <Icon name="key-outline" size={18} color="#00A66B" />
            <Text style={styles.addText}>Change M-PIN</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.addBtn, { borderColor: '#FF3B30' }]}
            onPress={async () => { await lockVaultSession(); setUnlocked(false); }}
          >
            <Icon name="lock-closed" size={18} color="#FF3B30" />
            <Text style={[styles.addText, { color: '#FF3B30' }]}>Lock vault now</Text>
          </TouchableOpacity>
          <Text style={styles.emptySub}>
            Vault auto-locks after 5 minutes. Encrypted files stay only in this phone’s private storage. Uninstalling the app removes them.
          </Text>
        </ScrollView>
      )}

      <Modal visible={!!detailDoc} transparent animationType="slide" onRequestClose={() => setDetailDoc(null)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.hero}>{detailDoc?.label}</Text>
            <Text style={styles.sub}>{detailDoc?.name}</Text>
            <Text style={[styles.section, { marginHorizontal: 0 }]}>Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
              {VAULT_CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.chip, detailDoc?.category === c.id && { backgroundColor: c.color }]}
                  onPress={async () => {
                    const updated = await updateVaultDoc(detailDoc.id, { category: c.id });
                    setDetailDoc(updated);
                    refreshVault();
                  }}
                >
                  <Text style={[styles.chipText, detailDoc?.category === c.id && styles.chipTextOn]}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <Text style={[styles.section, { marginHorizontal: 0 }]}>Expiry (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              value={expiryInput}
              onChangeText={setExpiryInput}
              placeholder="Optional — e.g. 2027-12-31"
              placeholderTextColor="#8696A0"
            />
            <TouchableOpacity
              style={styles.primary}
              onPress={async () => {
                let expiresAt = null;
                if (expiryInput.trim()) {
                  const t = Date.parse(expiryInput.trim());
                  if (!t) {
                    Alert.alert('Expiry', 'Use YYYY-MM-DD.');
                    return;
                  }
                  expiresAt = new Date(t).toISOString();
                }
                await updateVaultDoc(detailDoc.id, { expiresAt });
                setDetailDoc(null);
                refreshVault();
              }}
            >
              <Text style={styles.primaryText}>Save</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.addBtn} onPress={() => openDoc(detailDoc)} disabled={busy}>
              <Icon name="share-outline" size={18} color="#00A66B" />
              <Text style={styles.addText}>Share document file</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.addBtn} onPress={() => saveDocToPhone(detailDoc)} disabled={busy}>
              <Icon name="download-outline" size={18} color="#00A66B" />
              <Text style={styles.addText}>Save / export to phone</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.addBtn}
              onPress={async () => {
                await toggleVaultFavorite(detailDoc.id);
                setDetailDoc(null);
                refreshVault();
              }}
            >
              <Icon name="star-outline" size={18} color="#F5A623" />
              <Text style={styles.addText}>{detailDoc?.favorite ? 'Unfavorite' : 'Favorite'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setDetailDoc(null)}>
              <Text style={[styles.sub, { textAlign: 'center', marginTop: 8 }]}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={noteModal} transparent animationType="slide" onRequestClose={() => setNoteModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.hero}>{editingNote ? 'Edit note' : 'Private note'}</Text>
            <TextInput style={styles.input} value={noteTitle} onChangeText={setNoteTitle} placeholder="Title" placeholderTextColor="#8696A0" />
            <TextInput
              style={[styles.input, { height: 140, textAlignVertical: 'top' }]}
              value={noteBody}
              onChangeText={setNoteBody}
              placeholder="Write your note"
              placeholderTextColor="#8696A0"
              multiline
            />
            <TouchableOpacity style={styles.primary} onPress={saveNote}>
              <Text style={styles.primaryText}>{editingNote ? 'Save changes' : 'Save note'}</Text>
            </TouchableOpacity>
            {!!editingNote && (
              <TouchableOpacity
                style={styles.addBtn}
                onPress={() => shareNoteOnly({ title: noteTitle, body: noteBody, ...editingNote })}
              >
                <Icon name="share-social-outline" size={18} color="#00A66B" />
                <Text style={styles.addText}>Share note text only</Text>
              </TouchableOpacity>
            )}
            {!!editingNote && (
              <TouchableOpacity
                style={[styles.addBtn, { marginHorizontal: 0, borderColor: '#FF3B30' }]}
                onPress={() => Alert.alert('Delete note?', editingNote.title, [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      await removeVaultNote(editingNote.id);
                      setNoteModal(false);
                      setEditingNote(null);
                      refreshVault();
                    },
                  },
                ])}
              >
                <Text style={[styles.addText, { color: '#FF3B30' }]}>Delete note</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => { setNoteModal(false); setEditingNote(null); }}>
              <Text style={[styles.sub, { textAlign: 'center', marginTop: 12 }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={changeOpen} transparent animationType="slide" onRequestClose={() => setChangeOpen(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.hero}>Change M-PIN</Text>
            <TextInput style={styles.input} value={oldPin} onChangeText={setOldPin} keyboardType="number-pad" secureTextEntry maxLength={6} placeholder="Current M-PIN" placeholderTextColor="#8696A0" />
            <TextInput style={styles.input} value={newPin} onChangeText={setNewPin} keyboardType="number-pad" secureTextEntry maxLength={6} placeholder="New M-PIN" placeholderTextColor="#8696A0" />
            <TouchableOpacity
              style={styles.primary}
              onPress={async () => {
                try {
                  await changeVaultPin(oldPin, newPin);
                  setOldPin('');
                  setNewPin('');
                  setChangeOpen(false);
                  Alert.alert('Vault', 'M-PIN updated.');
                } catch (e) {
                  Alert.alert('Vault', e.message || 'Could not change M-PIN.');
                }
              }}
            >
              <Text style={styles.primaryText}>Update</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F0F2F5' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0F2F5' },
  heroIcon: {
    width: 72, height: 72, borderRadius: 36, backgroundColor: '#E8F5E9',
    alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginTop: 12,
  },
  hero: { fontSize: 20, fontWeight: '700', color: '#111', textAlign: 'center', marginVertical: 12 },
  note: { color: '#667781', lineHeight: 20, textAlign: 'center', marginBottom: 16 },
  input: {
    backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    marginBottom: 10, fontSize: 16, color: '#111',
  },
  primary: {
    backgroundColor: '#00A66B', borderRadius: 12, minHeight: 48,
    alignItems: 'center', justifyContent: 'center', marginTop: 8,
  },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  secondary: { marginTop: 16, alignSelf: 'center', flexDirection: 'row', alignItems: 'center' },
  secondaryText: { color: '#00A66B', fontWeight: '700', marginLeft: 8 },
  tabs: { flexDirection: 'row', padding: 12 },
  tab: { flex: 1, paddingVertical: 10, backgroundColor: '#E9EDEF', alignItems: 'center', marginHorizontal: 4, borderRadius: 12 },
  tabOn: { backgroundColor: '#00A66B' },
  tabText: { color: '#54656F', fontWeight: '700' },
  tabTextOn: { color: '#fff' },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginBottom: 8,
    backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 12, height: 42,
  },
  searchInput: { flex: 1, marginLeft: 8, color: '#111', fontSize: 15 },
  section: { marginHorizontal: 16, marginBottom: 6, marginTop: 4, color: '#667781', fontWeight: '700', fontSize: 12 },
  hint: { marginHorizontal: 16, marginBottom: 8, color: '#8696A0', fontSize: 12, lineHeight: 17 },
  catRow: { paddingHorizontal: 12, paddingBottom: 6, alignItems: 'center' },
  chip: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 16, backgroundColor: '#fff', marginRight: 8,
  },
  chipOn: { backgroundColor: '#00A66B' },
  chipText: { color: '#111', fontSize: 13 },
  chipTextOn: { color: '#fff', fontWeight: '700' },
  addBtn: {
    marginHorizontal: 16, marginVertical: 8, backgroundColor: '#fff', borderRadius: 12, minHeight: 48,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row',
    borderWidth: 1, borderColor: '#E9EDEF',
  },
  addText: { color: '#00A66B', fontWeight: '700', marginLeft: 8, fontSize: 16 },
  emptyBox: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 48 },
  empty: { textAlign: 'center', color: '#667781', marginTop: 12, fontSize: 17, fontWeight: '700' },
  emptySub: { textAlign: 'center', color: '#8696A0', marginTop: 8, lineHeight: 20 },
  card: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    marginHorizontal: 12, marginBottom: 8, padding: 14, borderRadius: 14,
  },
  cardIcon: {
    width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12,
  },
  name: { fontSize: 16, fontWeight: '600', color: '#111' },
  sub: { fontSize: 13, color: '#667781', marginTop: 2 },
  badge: { marginTop: 4, fontSize: 12, fontWeight: '700', color: '#EF6C00' },
  secureRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    borderRadius: 12, padding: 14, marginBottom: 8,
  },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#F0F2F5', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20 },
});

export default VaultScreen;
