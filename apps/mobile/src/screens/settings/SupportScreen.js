import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView,
  Alert, Image, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import * as ImagePicker from 'expo-image-picker';
import Icon from 'react-native-vector-icons/Ionicons';
import api from '../../services/api';
import { uploadMedia } from '../../services/mediaService';
import { toAbsoluteUrl } from '../../utils/media';

const SupportScreen = () => {
  const { user } = useSelector((state) => state.auth);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [shot, setShot] = useState(null);
  const [sending, setSending] = useState(false);
  const [tickets, setTickets] = useState([]);
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/support/tickets');
      setTickets(res.tickets || []);
    } catch (e) {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const pickShot = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });
    if (!result.canceled) setShot(result.assets[0]);
  };

  const submit = async () => {
    if (!subject.trim() || !body.trim()) {
      Alert.alert('Support', 'Add a subject and describe the problem.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      Alert.alert('Support', 'Add an email address so we can send the confirmation.');
      return;
    }
    setSending(true);
    try {
      let attachmentUrl = null;
      if (shot?.uri) {
        const uploaded = await uploadMedia({
          uri: shot.uri,
          type: shot.mimeType || 'image/jpeg',
          name: shot.fileName || `screenshot-${Date.now()}.jpg`,
        });
        attachmentUrl = uploaded.url || uploaded.mediaUrl || null;
      }
      const res = await api.post('/support/tickets', {
        subject: subject.trim(),
        body: body.trim(),
        contactEmail: email.trim(),
        attachmentUrl,
      });
      setSubject('');
      setBody('');
      setShot(null);
      setOpen(res);
      await load();
      Alert.alert(
        'Request received',
        `${res.ticket?.ref || 'Your ticket'} is open. A confirmation email is on its way. We will work on this within 48 hours.`
      );
    } catch (e) {
      const msg = e?.response?.data?.message || e?.message || 'Could not send the request. Check your connection and try again.';
      Alert.alert('Support', msg);
    } finally {
      setSending(false);
    }
  };

  const showTicket = async (id) => {
    try {
      const res = await api.get(`/support/tickets/${id}`);
      setOpen(res);
    } catch (e) {
      Alert.alert('Support', 'Could not open this ticket.');
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text style={styles.title}>Contact support</Text>
      <Text style={styles.lead}>
        Tell us what went wrong. You can attach a screenshot. We email a confirmation and reply within 48 hours from support@vymera.app.
      </Text>

      <Text style={styles.label}>Email</Text>
      <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@email.com" />
      <Text style={styles.label}>Subject</Text>
      <TextInput style={styles.input} value={subject} onChangeText={setSubject} placeholder="Short summary" />
      <Text style={styles.label}>What happened</Text>
      <TextInput style={[styles.input, styles.area]} value={body} onChangeText={setBody} placeholder="Steps, what you expected, and what you saw" multiline />

      <TouchableOpacity style={styles.shotBtn} onPress={pickShot}>
        <Icon name="image-outline" size={20} color="#075E54" />
        <Text style={styles.shotText}>{shot ? 'Screenshot added' : 'Add screenshot'}</Text>
      </TouchableOpacity>
      {!!shot?.uri && <Image source={{ uri: shot.uri }} style={styles.preview} />}

      <TouchableOpacity style={styles.send} onPress={submit} disabled={sending}>
        {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.sendText}>Submit request</Text>}
      </TouchableOpacity>

      <Text style={styles.section}>Your requests</Text>
      {tickets.map((t) => (
        <TouchableOpacity key={t.id} style={styles.row} onPress={() => showTicket(t.id)}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{t.subject}</Text>
            <Text style={styles.rowSub}>{t.ref} · {t.status}</Text>
          </View>
          <Icon name="chevron-forward" size={18} color="#999" />
        </TouchableOpacity>
      ))}
      {!tickets.length && <Text style={styles.rowSub}>No requests yet.</Text>}

      {!!open?.ticket && (
        <View style={styles.thread}>
          <Text style={styles.section}>{open.ticket.ref}</Text>
          {(open.messages || []).map((m) => (
            <View key={m.id} style={styles.msg}>
              <Text style={styles.msgWho}>{m.senderName}</Text>
              <Text style={styles.msgBody}>{m.body}</Text>
              {!!m.attachmentUrl && (
                <Image source={{ uri: toAbsoluteUrl(m.attachmentUrl) }} style={styles.preview} />
              )}
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  title: { fontSize: 22, fontWeight: '700', color: '#111' },
  lead: { color: '#667781', marginTop: 6, marginBottom: 16, lineHeight: 20 },
  label: { fontSize: 13, color: '#667781', marginBottom: 6, marginTop: 10 },
  input: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  area: { minHeight: 110, textAlignVertical: 'top' },
  shotBtn: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  shotText: { marginLeft: 8, color: '#075E54', fontWeight: '600' },
  preview: { width: '100%', height: 160, borderRadius: 10, marginTop: 10, backgroundColor: '#f3f4f6' },
  send: { backgroundColor: '#00A66B', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  sendText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  section: { marginTop: 24, marginBottom: 8, fontSize: 16, fontWeight: '700', color: '#111' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  rowTitle: { fontSize: 15, color: '#111' },
  rowSub: { fontSize: 12, color: '#667781', marginTop: 2 },
  thread: { marginTop: 8 },
  msg: { backgroundColor: '#f7f8fa', borderRadius: 10, padding: 12, marginBottom: 8 },
  msgWho: { fontSize: 12, color: '#667781', marginBottom: 4 },
  msgBody: { fontSize: 14, color: '#111', lineHeight: 20 },
});

export default SupportScreen;
