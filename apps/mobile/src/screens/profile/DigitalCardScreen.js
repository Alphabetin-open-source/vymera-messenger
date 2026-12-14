import React, { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, Share, Alert,
  KeyboardAvoidingView, Platform, Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import Icon from 'react-native-vector-icons/Ionicons';

const KEY = '@vymera_digital_card_v1';

const TEMPLATES = [
  {
    id: 'emerald',
    name: 'Emerald',
    header: '#0B3D2E',
    body: '#FFFFFF',
    accent: '#00A66B',
    text: '#111B21',
    muted: '#667781',
  },
  {
    id: 'slate',
    name: 'Slate',
    header: '#1F2937',
    body: '#FFFFFF',
    accent: '#0EA5E9',
    text: '#0F172A',
    muted: '#64748B',
  },
  {
    id: 'gold',
    name: 'Gold',
    header: '#1A1207',
    body: '#FFFBF5',
    accent: '#C9A227',
    text: '#1A1207',
    muted: '#6B5E4E',
  },
];

const Field = ({ label, value, onChange, placeholder, keyboardType, autoCapitalize }) => (
  <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput
      style={styles.fieldInput}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor="#A0AAB2"
      keyboardType={keyboardType}
      autoCapitalize={autoCapitalize}
    />
  </View>
);

const DigitalCardScreen = () => {
  const insets = useSafeAreaInsets();
  const { user } = useSelector((state) => state.auth);
  const [title, setTitle] = useState(user?.fullName || '');
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  const [website, setWebsite] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(`${user?.countryCode || ''}${user?.mobileNumber || ''}`);
  const [logoUri, setLogoUri] = useState(null);
  const [templateId, setTemplateId] = useState('emerald');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    AsyncStorage.getItem(KEY).then((raw) => {
      if (raw) {
        try {
          const c = JSON.parse(raw);
          setTitle(c.title || user?.fullName || '');
          setRole(c.role || '');
          setCompany(c.company || '');
          setWebsite(c.website || '');
          setEmail(c.email || user?.email || '');
          setPhone(c.phone || `${user?.countryCode || ''}${user?.mobileNumber || ''}`);
          setLogoUri(c.logoUri || null);
          setTemplateId(c.templateId || 'emerald');
        } catch (e) {}
      } else {
        setTitle(user?.fullName || '');
        setEmail(user?.email || '');
        setPhone(`${user?.countryCode || ''}${user?.mobileNumber || ''}`);
      }
      setReady(true);
    }).catch(() => setReady(true));
  }, [user]);

  const template = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0];

  const cardText = useMemo(() => ([
    title && title,
    role && role,
    company && company,
    phone && `Phone: ${phone}`,
    email && `Email: ${email}`,
    website && `Web: ${website}`,
    user?.alphaId && `Vymera ID: ${user.alphaId}`,
    'Shared via Vymera',
  ].filter(Boolean).join('\n')), [title, role, company, phone, email, website, user?.alphaId]);

  const payload = () => ({
    title: title.trim(),
    role: role.trim(),
    company: company.trim(),
    website: website.trim(),
    email: email.trim(),
    phone: phone.trim(),
    logoUri: logoUri || null,
    templateId,
  });

  const save = async () => {
    if (!title.trim()) {
      Alert.alert('Digital Card', 'Add your name first.');
      return false;
    }
    await AsyncStorage.setItem(KEY, JSON.stringify(payload()));
    return true;
  };

  const pickLogo = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Digital Card', 'Allow photo access to upload a logo.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (result.canceled) return;
      const uri = result.assets?.[0]?.uri;
      if (uri) setLogoUri(uri);
    } catch (e) {
      Alert.alert('Digital Card', 'Could not open gallery.');
    }
  };

  const buildVCard = () => ([
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${title.trim()}`,
    role.trim() ? `TITLE:${role.trim()}` : null,
    company.trim() ? `ORG:${company.trim()}` : null,
    phone.trim() ? `TEL;TYPE=CELL:${phone.trim()}` : null,
    email.trim() ? `EMAIL:${email.trim()}` : null,
    website.trim() ? `URL:${website.trim()}` : null,
    user?.alphaId ? `NOTE:Vymera ID ${user.alphaId}` : null,
    'END:VCARD',
  ].filter(Boolean).join('\n'));

  const saveToPhone = async () => {
    const ok = await save();
    if (!ok) return;
    setBusy(true);
    try {
      const dir = FileSystem.documentDirectory || FileSystem.cacheDirectory;
      const safe = (title.trim() || 'vymera-card').replace(/[^\w\-]+/g, '_').slice(0, 40);
      const path = `${dir}${safe}.vcf`;
      await FileSystem.writeAsStringAsync(path, buildVCard(), { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, {
          mimeType: 'text/vcard',
          dialogTitle: 'Save digital card',
          UTI: 'public.vcard',
        });
      } else {
        Alert.alert('Digital Card', 'Card details saved on this phone.');
      }
    } catch (e) {
      Alert.alert('Digital Card', e.message || 'Could not save the card file.');
    } finally {
      setBusy(false);
    }
  };

  const shareCard = async () => {
    const ok = await save();
    if (!ok) return;
    try {
      await Share.share({
        title: title.trim() || 'Digital Card',
        message: cardText,
      });
    } catch (e) {
      Alert.alert('Digital Card', 'Could not open the share sheet.');
    }
  };

  if (!ready) return <View style={styles.page} />;

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 + insets.bottom }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.section}>Preview</Text>
        <View style={[styles.card, { backgroundColor: template.body, borderColor: '#E5E7EB' }]}>
          <View style={[styles.cardHeader, { backgroundColor: template.header }]}>
            {logoUri ? (
              <Image source={{ uri: logoUri }} style={styles.logo} />
            ) : (
              <View style={[styles.logoFallback, { backgroundColor: template.accent }]}>
                <Text style={styles.logoLetter}>{(title || 'V').charAt(0).toUpperCase()}</Text>
              </View>
            )}
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.cardNameLight} numberOfLines={1}>{title || 'Your name'}</Text>
              {!!role && <Text style={styles.cardRoleLight} numberOfLines={1}>{role}</Text>}
            </View>
          </View>
          <View style={styles.cardBody}>
            {!!company && (
              <View style={styles.metaRow}>
                <Icon name="business-outline" size={16} color={template.accent} />
                <Text style={[styles.metaText, { color: template.text }]}>{company}</Text>
              </View>
            )}
            {!!phone && (
              <View style={styles.metaRow}>
                <Icon name="call-outline" size={16} color={template.accent} />
                <Text style={[styles.metaText, { color: template.text }]}>{phone}</Text>
              </View>
            )}
            {!!email && (
              <View style={styles.metaRow}>
                <Icon name="mail-outline" size={16} color={template.accent} />
                <Text style={[styles.metaText, { color: template.text }]}>{email}</Text>
              </View>
            )}
            {!!website && (
              <View style={styles.metaRow}>
                <Icon name="globe-outline" size={16} color={template.accent} />
                <Text style={[styles.metaText, { color: template.text }]}>{website}</Text>
              </View>
            )}
            {!!user?.alphaId && (
              <Text style={[styles.idTag, { color: template.accent, backgroundColor: `${template.accent}18` }]}>
                Vymera ID · {user.alphaId}
              </Text>
            )}
          </View>
        </View>

        <Text style={styles.section}>Templates</Text>
        <View style={styles.templateRow}>
          {TEMPLATES.map((t) => (
            <TouchableOpacity
              key={t.id}
              style={[styles.templateChip, templateId === t.id && styles.templateChipOn]}
              onPress={() => setTemplateId(t.id)}
            >
              <View style={[styles.templateSwatch, { backgroundColor: t.header }]} />
              <Text style={[styles.templateName, templateId === t.id && { color: '#00A66B' }]}>{t.name}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity style={styles.logoBtn} onPress={pickLogo}>
          <Icon name="image-outline" size={18} color="#00A66B" />
          <Text style={styles.logoBtnText}>{logoUri ? 'Change logo' : 'Upload logo'}</Text>
        </TouchableOpacity>
        {!!logoUri && (
          <TouchableOpacity onPress={() => setLogoUri(null)} style={{ marginBottom: 8 }}>
            <Text style={styles.clearLogo}>Remove logo</Text>
          </TouchableOpacity>
        )}

        <Text style={styles.section}>Details</Text>
        <View style={styles.formCard}>
          <Field label="Full name" value={title} onChange={setTitle} placeholder="Your full name" />
          <Field label="Role / title" value={role} onChange={setRole} placeholder="e.g. Founder" />
          <Field label="Company" value={company} onChange={setCompany} placeholder="Company or business" />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="Phone" keyboardType="phone-pad" />
          <Field label="Email" value={email} onChange={setEmail} placeholder="Email" keyboardType="email-address" autoCapitalize="none" />
          <Field label="Website" value={website} onChange={setWebsite} placeholder="https://" autoCapitalize="none" />
        </View>

        <TouchableOpacity style={styles.primary} onPress={shareCard} disabled={busy}>
          <Icon name="share-social-outline" size={18} color="#fff" />
          <Text style={styles.primaryText}>Share digital card</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={saveToPhone} disabled={busy}>
          <Icon name="download-outline" size={18} color="#00A66B" />
          <Text style={styles.secondaryText}>Save to phone (.vcf)</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.ghost}
          onPress={async () => {
            const ok = await save();
            if (ok) Alert.alert('Digital Card', 'Saved on this phone.');
          }}
        >
          <Text style={styles.ghostText}>Save draft</Text>
        </TouchableOpacity>
        <Text style={styles.note}>
          Preview updates as you type. Card and logo stay on this phone until you share. Saving exports a contact file (.vcf) only.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F0F2F5' },
  section: {
    color: '#667781', fontWeight: '800', fontSize: 11, marginBottom: 8,
    marginLeft: 2, textTransform: 'uppercase', letterSpacing: 0.8,
  },
  card: {
    borderRadius: 18, marginBottom: 18, overflow: 'hidden',
    borderWidth: 1, elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row', alignItems: 'center', padding: 16,
  },
  logo: { width: 56, height: 56, borderRadius: 14 },
  logoFallback: {
    width: 56, height: 56, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
  },
  logoLetter: { fontSize: 24, fontWeight: '800', color: '#fff' },
  cardNameLight: { color: '#fff', fontSize: 20, fontWeight: '800' },
  cardRoleLight: { color: 'rgba(255,255,255,0.82)', marginTop: 2, fontSize: 13, fontWeight: '600' },
  cardBody: { padding: 16 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  metaText: { marginLeft: 10, fontSize: 14, fontWeight: '600', flex: 1 },
  idTag: {
    alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: 12, fontWeight: '800', fontSize: 12, overflow: 'hidden',
  },
  templateRow: { flexDirection: 'row', marginBottom: 12 },
  templateChip: {
    flex: 1, marginRight: 8, backgroundColor: '#fff', borderRadius: 12,
    padding: 10, alignItems: 'center', borderWidth: 1, borderColor: '#E9EDEF',
  },
  templateChipOn: { borderColor: '#00A66B', backgroundColor: '#E8F5E9' },
  templateSwatch: { width: 36, height: 18, borderRadius: 6, marginBottom: 6 },
  templateName: { fontSize: 12, fontWeight: '700', color: '#54656F' },
  logoBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff', borderRadius: 12, minHeight: 46, marginBottom: 8,
    borderWidth: 1, borderColor: '#E9EDEF',
  },
  logoBtnText: { marginLeft: 8, color: '#00A66B', fontWeight: '700' },
  clearLogo: { color: '#C62828', textAlign: 'center', fontWeight: '600' },
  formCard: {
    backgroundColor: '#fff', borderRadius: 16, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: '#E9EDEF',
  },
  field: { marginBottom: 12 },
  fieldLabel: {
    color: '#667781', fontWeight: '700', fontSize: 11, marginBottom: 6,
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  fieldInput: {
    backgroundColor: '#F7F8FA', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11,
    fontSize: 16, color: '#111', borderWidth: 1, borderColor: '#E9EDEF',
  },
  primary: {
    marginTop: 8, backgroundColor: '#00A66B', borderRadius: 12, minHeight: 50,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  primaryText: { color: '#fff', fontWeight: '700', marginLeft: 8, fontSize: 16 },
  secondary: {
    marginTop: 10, backgroundColor: '#fff', borderRadius: 12, minHeight: 48,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#E9EDEF',
  },
  secondaryText: { color: '#00A66B', fontWeight: '700', fontSize: 16, marginLeft: 8 },
  ghost: { marginTop: 10, alignItems: 'center', paddingVertical: 10 },
  ghostText: { color: '#54656F', fontWeight: '700' },
  note: { textAlign: 'center', color: '#8696A0', marginTop: 10, lineHeight: 18, fontSize: 13 },
});

export default DigitalCardScreen;
