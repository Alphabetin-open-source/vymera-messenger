import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
} from 'react-native';
import api from '../../services/api';

// In-app legal pages — keep in sync with /privacy, /terms and /refund.
const SECTIONS = {
  privacy: {
    title: 'Privacy Policy',
    body: [
      ['Who we are', 'Vymera is operated by Alphabetin Consulting & IT Services Pvt Ltd. This policy explains what the app collects and why. It matches the information we provide for app-store review.'],
      ['Account data', 'We collect the mobile number you use to sign in, your name, username, Vymera ID, profile photo, about text, and the email you give on a support request.'],
      ['Messages and calls', 'Text messages are encrypted on your phone before they are sent. The server relays that encrypted copy only until the other phone receives it, then deletes the message body. Delivery and read ticks (single / double / blue) update from your phone’s connection. Chats stay on this phone. A chat backup is encrypted on this phone and saved to the Google Drive folder you choose. Voice and video calls connect through our call service and are not end-to-end encrypted. After a call ends, a short call log (missed, rejected or duration) can appear in the 1:1 chat with that person, the same way many messaging apps show call history. We do not use chats to show ads.'],
      ['Notifications', 'We use a device push token and a quiet on-device alert poll so message and call alerts can reach you when the app is closed or the screen is locked. Vymera does not keep a permanent “running” notification in the shade when you are idle. Heads-up banners appear only when a new message or an incoming call arrives. An ongoing-call card may show only while a call is connected. Lock-screen text is hidden by default. You can change preview, sound, vibration, full-screen call and OEM autostart options under Profile → Notifications, or turn notifications off in system settings.'],
      ['Contacts', 'If you allow contacts, the app reads the names and phone numbers saved on this phone so you can see your address book. Only the phone numbers are sent to our server, and only to check which contacts already use Vymera. Names stay on this phone. We do not sell contacts or use them for advertising. You can turn this off in system settings.'],
      ['Camera, microphone and files', 'Camera and microphone are used for photos, voice messages and calls. Photos and files are uploaded only when you attach them.'],
      ['Location', 'Location is read only when you choose Share location. We do not track your location in the background.'],
      ['Vault and Digital Card', 'Document Vault encrypts ID, finance, medical and other files on this phone (M-PIN / biometrics). Documents are stored as encrypted files in the app’s private storage on the device; private notes stay in on-device app storage. Optional Vault cloud sync uploads an encrypted package (ciphertext + key material only) so you can restore documents after a phone change — Vymera cannot read the files. Notes are device-local unless you choose a future sync. Digital Card details and logos stay on this phone until you share them.'],
      ['Status', 'Status updates you post may include text, photos, videos, songs or tags. They are visible to your contacts according to the status feature and expire after about 24 hours.'],
      ['Broadcast', 'When you send a broadcast, a separate encrypted copy is placed in each selected 1:1 chat so both you and that contact can see it in that chat’s history.'],
      ['Channels', 'Channels are public broadcast feeds for business, entertainment, news or other updates (in Updates, like WhatsApp). Anyone can create a channel, upload a logo, share an invite link, and post text, photos, videos, files, audio, location or polls. Followers see posts, channel info and follower count — not each other. A channel can show a verified mark after 1,00,000 followers, or when Vymera admin verifies it. The official Vymera channel is always verified, and every account follows it automatically so product updates can reach you. You can unfollow other channels any time.'],
      ['Support', 'A support ticket can include your description and a screenshot. We keep it so we can reply, then close it. Replies are sent from support@vymera.app.'],
      ['Phone number', 'Your number is used for the one-time sign-in code. The code is accepted only on a phone that has that SIM. When the phone reports the SIM number, a different number cannot sign in. It is not listed to other members inside a group. People can find you by username, Vymera ID, QR code, or a number that is already in their own contacts.'],
      ['Delete account', 'Delete Account in Profile works only on the phone whose SIM is the account number. If you no longer have that SIM, use https://api.vymera.app/delete-account.'],
      ['How long we keep data', 'Account data stays while the account is active. Delete Account in Profile, or https://api.vymera.app/delete-account, removes your phone number, name, photo and the content of messages you sent. A limited security record may be kept where the law or fraud prevention requires it. This is deletion, not deactivation.'],
      ['Children', 'Vymera is not for children under 13. Do not create an account if you are under 13.'],
      ['Your choices', 'You can access, correct, export or delete your data in the app. Other requests: privacy@vymera.app.'],
      ['Contact', 'Privacy: privacy@vymera.app. Support: support@vymera.app. General: info@vymera.app. Legal / grievance: legal@vymera.app.'],
    ],
    path: '/privacy',
  },
  terms: {
    title: 'Terms of Service',
    body: [
      ['Agreement', 'These terms are between you and Alphabetin Consulting & IT Services Pvt Ltd for the Vymera app and website. By creating an account or continuing to use Vymera, you agree to them and the Privacy Policy.'],
      ['Eligibility', 'You must be at least 13 years old. If you are under 18, you may use Vymera only if a parent or guardian agrees. You must use a mobile number you are allowed to use.'],
      ['Your account', 'You sign in with a one-time code on the phone that has that SIM. Do not share the code. Delete Account in the app works only on that phone. You can also delete from https://api.vymera.app/delete-account.'],
      ['Acceptable use', 'Do not harass, threaten, spam, scam, impersonate anyone, or share illegal content. You can report a user, profile or message, and you can block someone. Blocking stops new messages between you. We may remove content or suspend an account that breaks these terms.'],
      ['Your content', 'Text messages are encrypted on your phone before they are sent. The server relays them until the other phone has them, then deletes the message body. Logout removes chats from this phone. Restore uses the encrypted Google Drive backup, not a copy kept by Vymera.'],
      ['Calls', 'Voice and video calls depend on your network and connect through our call service. They are not end-to-end encrypted. After a call, a short call log can appear in the chat with that person. Call history also stays on this phone and is removed when you log out. Hold pauses your side of the call until you resume. Adding someone mid-call may move the call into a group conference. Free group calls may be limited in length. Incoming-call alerts are short-lived; a late delivery after the call has ended should not keep ringing.'],
      ['Channels', 'Channels let you publish updates to followers. Only channel admins can post. Followers cannot see other followers. Illegal, spam or impersonating channel content may be removed. The official Vymera channel is managed by the Vymera team.'],
      ['Notifications', 'Message and call pop-ups appear only when something new arrives. The app must not keep a permanent idle notification. You can control sound, preview and lock-screen behaviour in Profile → Notifications and in system settings.'],
      ['Support', 'Support requests are handled from inside the app and by email at support@vymera.app. We aim to respond within 48 hours.'],
      ['Service changes', 'The app is provided as available. We may change or stop a feature. We are not liable for loss caused by network failure, a lost phone, or use of the service that breaks these terms, except where the law does not allow that limit.'],
      ['Law', 'These terms are governed by the laws of India.'],
      ['Contact', 'Questions about these terms: legal@vymera.app or support@vymera.app. Privacy: privacy@vymera.app.'],
    ],
    path: '/terms',
  },
  refund: {
    title: 'Refund Policy',
    body: [
      ['Current service', 'Creating an account, chatting, and standard voice and video calls on Vymera do not require a purchase inside the app.'],
      ['If you pay later', 'If a paid plan or in-app purchase is offered, you may request a refund within 7 days of the purchase when the plan has not been substantially used. Purchases made through Google Play or the App Store follow that store’s refund rules as well.'],
      ['How to ask', 'Open Profile → Support, or email support@vymera.app with your username, the purchase date, and the reason. Include the store order number if you paid through a store.'],
      ['Timing', 'Approved refunds are sent to the original payment method within 5 to 10 business days after approval. Store refunds follow the store’s own timing.'],
      ['What we cannot refund', 'We cannot refund a plan after the 7-day window, or a purchase that was fully used, except where the law requires it.'],
    ],
    path: '/refund',
  },
};

const LegalScreen = ({ navigation, route }) => {
  const [tab, setTab] = useState(route?.params?.doc || 'privacy');
  const doc = SECTIONS[tab];

  const openWeb = () => {
    const base = api.defaults.baseURL?.replace(/\/api\/?$/, '') || 'https://api.vymera.app';
    Linking.openURL(`${base}${doc.path}`).catch(() => {});
  };

  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {Object.keys(SECTIONS).map((key) => (
          <TouchableOpacity
            key={key}
            style={[styles.tabBtn, tab === key && styles.tabActive]}
            onPress={() => setTab(key)}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>
              {SECTIONS[key].title.split(' ')[0]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }}>
        <Text style={styles.title}>{doc.title}</Text>
        <Text style={styles.updated}>Last updated: 12 December 2026</Text>
        {doc.body.map(([h, p]) => (
          <View key={h} style={{ marginTop: 18 }}>
            <Text style={styles.heading}>{h}</Text>
            <Text style={styles.para}>{p}</Text>
          </View>
        ))}
        <TouchableOpacity onPress={openWeb} style={styles.webLink}>
          <Text style={styles.webLinkText}>Open on web</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const GREEN = '#00A66B';
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#eee' },
  tabBtn: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabActive: { borderBottomWidth: 3, borderBottomColor: GREEN },
  tabText: { color: '#777', fontWeight: '500' },
  tabTextActive: { color: GREEN, fontWeight: '700' },
  body: { paddingHorizontal: 20 },
  title: { fontSize: 24, fontWeight: '800', color: '#111', marginTop: 20 },
  updated: { color: '#999', fontSize: 12, marginTop: 4, fontStyle: 'italic' },
  heading: { fontSize: 16, fontWeight: '700', color: GREEN, marginBottom: 6 },
  para: { fontSize: 14, color: '#444', lineHeight: 21 },
  webLink: { marginTop: 28, alignItems: 'center' },
  webLinkText: { color: '#00A66B', fontSize: 14 },
});

export default LegalScreen;
