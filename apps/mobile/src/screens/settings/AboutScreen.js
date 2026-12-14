import React from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Constants from 'expo-constants';

const GITHUB_URL = 'https://github.com/Alphabetin-open-source/vymera-messenger';

const AboutScreen = ({ navigation }) => {
  const version = Constants.expoConfig?.version || '1.0.0';

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ alignItems: 'center' }}>
      <View style={styles.logo}>
        <Text style={styles.logoText}>V</Text>
      </View>
      <Text style={styles.appName}>Vymera</Text>
      <Text style={styles.version}>Version {version}</Text>

      <View style={styles.ossBadge}>
        <Icon name="logo-github" size={14} color="#007A4D" />
        <Text style={styles.ossBadgeText}>India's First Open-Source Messenger</Text>
      </View>

      <Text style={styles.tagline}>
        Secure. Fast. Open. Vymera is free and open source — every line of code is public on GitHub,
        licensed MIT OR Apache-2.0, so anyone can audit, verify and improve it.
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardLabel}>Powered by</Text>
        <Text style={styles.company}>Alphabetin Consulting & IT Services Pvt Ltd</Text>
        <Text style={styles.companySub}>An IT company building secure communication products.</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardLabel}>Open Source</Text>
        <Text style={styles.companySub}>
          Vymera is free for everyone — no ads, no data selling.{"\n"}
          Inspect the code, report bugs, or contribute on GitHub.
        </Text>
      </View>

      <TouchableOpacity style={styles.link} onPress={() => Linking.openURL(GITHUB_URL)}>
        <Icon name="logo-github" size={20} color="#00A66B" />
        <Text style={styles.linkText}>github.com/Alphabetin-open-source/vymera-messenger</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.link} onPress={() => Linking.openURL('https://vymera.app/open-source.html')}>
        <Icon name="globe-outline" size={20} color="#00A66B" />
        <Text style={styles.linkText}>vymera.app/open-source</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.link} onPress={() => Linking.openURL('mailto:support@vymera.app')}>
        <Icon name="mail-outline" size={20} color="#00A66B" />
        <Text style={styles.linkText}>support@vymera.app</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.link} onPress={() => navigation.navigate('Legal', { doc: 'privacy' })}>
        <Icon name="document-text-outline" size={20} color="#00A66B" />
        <Text style={styles.linkText}>Privacy, Terms and Refund</Text>
      </TouchableOpacity>

      <Text style={styles.copyright}>
        © {new Date().getFullYear()} Alphabetin Consulting & IT Services Pvt Ltd.{'\n'}All rights reserved.
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  logo: {
    width: 88, height: 88, borderRadius: 22, backgroundColor: '#00A66B',
    justifyContent: 'center', alignItems: 'center', marginTop: 48,
  },
  logoText: { color: '#fff', fontSize: 44, fontWeight: 'bold' },
  appName: { fontSize: 26, fontWeight: '800', marginTop: 14 },
  version: { fontSize: 14, color: '#888', marginTop: 4 },
  ossBadge: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#E8F5EE', borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 5, marginTop: 10,
    borderWidth: 1, borderColor: '#00A66B', gap: 6,
  },
  ossBadgeText: { fontSize: 11, fontWeight: '700', color: '#007A4D', letterSpacing: 0.3 },
  tagline: { fontSize: 14, color: '#666', marginTop: 14, textAlign: 'center', paddingHorizontal: 40, lineHeight: 20 },
  card: {
    backgroundColor: '#fff', borderRadius: 12, padding: 20,
    marginTop: 28, marginHorizontal: 24, alignItems: 'center',
    alignSelf: 'stretch',
  },
  cardLabel: { fontSize: 12, color: '#999', textTransform: 'uppercase', letterSpacing: 1 },
  company: { fontSize: 16, fontWeight: '700', color: '#000', marginTop: 6, textAlign: 'center' },
  companySub: { fontSize: 13, color: '#666', marginTop: 6, textAlign: 'center', lineHeight: 19 },
  link: { flexDirection: 'row', alignItems: 'center', marginTop: 20 },
  linkText: { fontSize: 13, color: '#00A66B', marginLeft: 6, flexShrink: 1 },
  copyright: { fontSize: 12, color: '#aaa', textAlign: 'center', marginVertical: 32, lineHeight: 18 },
});

export default AboutScreen;
