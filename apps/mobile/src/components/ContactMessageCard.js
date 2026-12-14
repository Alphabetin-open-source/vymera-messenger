import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Linking,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { buildContactPayload, parseContactPayload } from '../utils/contactCard';

/**
 * WhatsApp-style contact bubble with Call + Save actions.
 */
export default function ContactMessageCard({ content, textColor = '#111' }) {
  const card = parseContactPayload(content);

  const saveContact = async () => {
    try {
      const dir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      const safe = (card.name || 'contact').replace(/[^\w\-]+/g, '_').slice(0, 40);
      const path = `${dir}${safe}.vcf`;
      const vcard = card.vcard || buildContactPayload(card).vcard;
      await FileSystem.writeAsStringAsync(path, vcard, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'text/vcard', dialogTitle: 'Save contact' });
      } else if (card.number) {
        Linking.openURL(`tel:${card.number}`).catch(() => {});
      } else {
        Alert.alert('Contact', 'Saved card is ready to share from your files.');
      }
    } catch (e) {
      Alert.alert('Contact', 'Could not save this contact.');
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{(card.name || 'C').charAt(0).toUpperCase()}</Text>
        </View>
        <View style={styles.meta}>
          <Text style={[styles.name, { color: textColor }]} numberOfLines={1}>
            {card.name || 'Contact'}
          </Text>
          {!!card.number && <Text style={styles.number}>{card.number}</Text>}
        </View>
      </View>
      <View style={styles.actions}>
        {!!card.number && (
          <TouchableOpacity
            style={styles.action}
            onPress={() => Linking.openURL(`tel:${card.number}`).catch(() => {})}
          >
            <Icon name="call-outline" size={16} color="#00A66B" />
            <Text style={styles.actionText}>Call</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.action} onPress={saveContact}>
          <Icon name="person-add-outline" size={16} color="#00A66B" />
          <Text style={styles.actionText}>Save</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minWidth: 200,
    paddingVertical: 4,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A66B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 18 },
  meta: { flex: 1, marginLeft: 10 },
  name: { fontSize: 15, fontWeight: '700' },
  number: { fontSize: 13, color: '#667781', marginTop: 2 },
  actions: {
    flexDirection: 'row',
    marginTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
    paddingTop: 8,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 16,
    paddingVertical: 2,
  },
  actionText: { color: '#00A66B', fontWeight: '700', fontSize: 13, marginLeft: 4 },
});
