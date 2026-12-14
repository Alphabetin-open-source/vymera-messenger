import React from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';

const FAQS = [
  {
    q: 'How do I start a chat?',
    a: 'Go to the Chats tab, tap the search/new-chat icon and pick a contact, or search by username, mobile number or Vymera ID.',
  },
  {
    q: 'What do the ticks mean?',
    a: 'One grey tick = sent. Two grey ticks = delivered. Two blue ticks = read.',
  },
  {
    q: 'How do voice & video calls work?',
    a: 'Tap the call/video icons in a chat. Answer opens the call instantly. On video, controls hide after pickup (tap to show) and you can drag your self-view. On voice, controls stay on screen. After the call, a missed/ended log appears in that chat.',
  },
  {
    q: 'When do notification pop-ups show?',
    a: 'Only when a new message or incoming call arrives — not as a permanent “running” icon. An ongoing-call card appears only while a call is connected. Tune sound and preview under Profile → Notifications.',
  },
  {
    q: 'How do I share photos, videos, documents or location?',
    a: 'In a chat, tap the attach icon and choose Document, Camera, Gallery, Audio, Location, Contact, Poll, View once, GIF or Schedule.',
  },
  {
    q: 'What is Vault?',
    a: 'Profile → Vault stores ID, finance, medical and other files encrypted on this phone only, behind your M-PIN / biometrics. Files never leave the device.',
  },
  {
    q: 'How do Broadcast and Digital Card work?',
    a: 'Broadcast sends one text or attachment (photo/video/document) to many chats without a group. Digital Card shows a live premium preview with templates and optional logo; you can share it or save a .vcf contact file on this phone.',
  },
  {
    q: 'How does My status work?',
    a: 'Open the Status tab → My status to post photo, video (up to 30s), text with templates, song or tags. Updates disappear after about 24 hours. Long-press My status to delete yours.',
  },
  {
    q: 'Why am I missing notifications when the app is closed?',
    a: 'Open Profile → Notifications and allow alerts, turn off battery optimization, and enable OEM autostart if your phone has it. Also open Vymera once while online so the push token registers.',
  },
  {
    q: 'How do I back up my chats?',
    a: 'Profile → Chat backup. Choose a Google account / Drive folder, set an encryption password, then Back up. Restore uses that encrypted Drive copy — Vymera does not keep chat bodies on the server.',
  },
];

const HelpScreen = ({ navigation }) => (
  <ScrollView style={styles.container}>
    <View style={styles.header}>
      <Icon name="help-buoy-outline" size={44} color="#00A66B" />
      <Text style={styles.headerTitle}>How can we help?</Text>
    </View>

    {FAQS.map((f, i) => (
      <View key={i} style={styles.faq}>
        <Text style={styles.q}>{f.q}</Text>
        <Text style={styles.a}>{f.a}</Text>
      </View>
    ))}

    <TouchableOpacity
      style={styles.contact}
      onPress={() => navigation.navigate('Support')}
    >
      <Icon name="mail-outline" size={22} color="#00A66B" />
      <Text style={styles.contactText}>Contact support — support@vymera.app</Text>
    </TouchableOpacity>

    <TouchableOpacity
      style={styles.contact}
      onPress={() => Linking.openURL('https://vymera.app')}
    >
      <Icon name="globe-outline" size={22} color="#00A66B" />
      <Text style={styles.contactText}>Visit vymera.app</Text>
    </TouchableOpacity>
  </ScrollView>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  header: { alignItems: 'center', padding: 28, backgroundColor: '#fff' },
  headerTitle: { fontSize: 18, fontWeight: '700', marginTop: 10 },
  faq: { backgroundColor: '#fff', marginHorizontal: 16, marginTop: 12, padding: 16, borderRadius: 12 },
  q: { fontSize: 15, fontWeight: '600', color: '#000' },
  a: { fontSize: 14, color: '#555', marginTop: 6, lineHeight: 20 },
  contact: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff',
    marginHorizontal: 16, marginTop: 12, padding: 16, borderRadius: 12,
  },
  contactText: { fontSize: 15, color: '#00A66B', marginLeft: 10 },
});

export default HelpScreen;
