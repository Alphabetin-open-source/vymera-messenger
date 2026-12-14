import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Share,
  ScrollView,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';

const INVITE_LINK = 'https://api.vymera.app/invite';
const APP_LINK = 'https://vymera.app/#download';

const InviteFriendsScreen = () => {
  const insets = useSafeAreaInsets();
  const { user } = useSelector((state) => state.auth);

  const invite = async () => {
    try {
      const id = user?.alphaId || user?.username || '';
      await Share.share({
        title: 'Join me on Vymera',
        message:
          `Chat with me on Vymera.\n\n` +
          `${INVITE_LINK}\n\n` +
          `Get the app: ${APP_LINK}\n` +
          (id ? `Add me with ID: ${id}\nUsername: @${user?.username || id}` : ''),
        url: INVITE_LINK,
      });
    } catch (e) {}
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
    >
      <View style={styles.hero}>
        <Icon name="people-circle-outline" size={72} color="#00A66B" />
        <Text style={styles.title}>Invite friends to Vymera</Text>
        <Text style={styles.sub}>
          Share Vymera with your friends. Once they install the app they can
          add you with your QR code or your ID. Your phone number is not included.
        </Text>
      </View>

      <TouchableOpacity style={styles.btn} onPress={invite}>
        <Icon name="share-social-outline" size={22} color="#fff" />
        <Text style={styles.btnText}>Share invite link</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F0F0' },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 24, justifyContent: 'space-between' },
  hero: { alignItems: 'center', paddingTop: 24 },
  title: { fontSize: 22, fontWeight: '700', color: '#111', marginTop: 16, textAlign: 'center' },
  sub: {
    fontSize: 15,
    color: '#666',
    textAlign: 'center',
    lineHeight: 22,
    marginTop: 12,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00A66B',
    paddingVertical: 14,
    borderRadius: 26,
    marginTop: 28,
  },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700', marginLeft: 10 },
});

export default InviteFriendsScreen;
