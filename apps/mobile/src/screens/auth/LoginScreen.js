import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  Linking,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  NativeModules,
  AppState,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sendOTPAsync, clearError } from '../../redux/slices/authSlice';
import { assertSimMatches, readSim } from '../../utils/simNumber';
import { useKeyboardOverlap } from '../../utils/keyboardInset';

const LoginScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { inset: keyboardOverlap, onLayout: onKeyboardLayout } = useKeyboardOverlap();
  const [countryCode, setCountryCode] = useState('+91');
  const [mobileNumber, setMobileNumber] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [simNumbers, setSimNumbers] = useState([]);
  const [simSlots, setSimSlots] = useState([]);
  const [pickedSlot, setPickedSlot] = useState(0);
  const [simNote, setSimNote] = useState('');
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const simShown = useRef(false);
  const dispatch = useDispatch();
  const { isLoading, error } = useSelector((state) => state.auth);

  React.useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 1000,
      useNativeDriver: true,
    }).start();
    const applySim = (sim, refresh) => {
      if (!sim.present) {
        setSimSlots([]);
        setSimNumbers([]);
        setSimNote('No SIM in this phone. The code is sent only to a SIM that is in this phone.');
        return;
      }
      const keepChoice = refresh && simShown.current;
      simShown.current = true;
      setSimSlots(sim.slots || []);
      setSimNumbers(sim.numbers || []);
      const firstKnown = (sim.slots || []).find((slot) => slot.number) || null;
      if (!keepChoice && firstKnown) {
        setPickedSlot(firstKnown.slot);
        setMobileNumber(firstKnown.number);
      }
      if ((sim.slots || []).length > 1) {
        setSimNote(sim.numbers.length > 1
          ? 'Choose the SIM in this phone. The code goes only to that number.'
          : 'Both SIMs are in this phone. Choose one. If a SIM has no number, tap it and type that number.');
        return;
      }
      if (keepChoice) return;
      if (!sim.numbers.length) {
        NativeModules.SimModule?.requestPhoneHint?.()
          .then((hint) => {
            const digits = String(hint || '').replace(/\D/g, '').slice(-10);
            if (digits.length === 10) {
              setSimNumbers([digits]);
              setMobileNumber(digits);
              setSimNote('This is the number saved on this phone.');
              return;
            }
            setSimNote('SIM is in this phone. Type that mobile number and the code will be sent by SMS.');
          })
          .catch(() => {
            setSimNote('SIM is in this phone. Type that mobile number and the code will be sent by SMS.');
          });
        return;
      }
      setSimNote('This is the number on the SIM in this phone.');
    };
    readSim().then((sim) => applySim(sim, false)).catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') readSim().then((sim) => applySim(sim, true)).catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const chooseSlot = (slot) => {
    setPickedSlot(slot.slot);
    if (slot.number) {
      setMobileNumber(slot.number);
      return;
    }
    setMobileNumber('');
    NativeModules.SimModule?.requestPhoneHint?.()
      .then((hint) => {
        const digits = String(hint || '').replace(/\D/g, '').slice(-10);
        if (digits.length !== 10) return;
        setSimSlots((prev) => prev.map((item) => (
          item.slot === slot.slot ? { ...item, number: digits } : item
        )));
        setSimNumbers((prev) => [...new Set([...prev, digits])]);
        setMobileNumber(digits);
      })
      .catch(() => {});
  };

  const selectedSlot = simSlots.find((slot) => slot.slot === pickedSlot) || simSlots[0];
  const numberLocked = !!(selectedSlot && selectedSlot.number);

  const sendCode = async () => {
    const sim = await assertSimMatches(countryCode, mobileNumber);
    if (!sim.ok) {
      Alert.alert('Use this phone', sim.reason);
      return;
    }
    try {
      const result = await dispatch(sendOTPAsync({ countryCode, mobileNumber }));
      if (result.type === 'auth/sendOTP/fulfilled') {
        navigation.navigate('OTP', { countryCode, mobileNumber });
      } else if (result.type === 'auth/sendOTP/rejected') {
        Alert.alert('OTP', result.payload || 'Could not send the code. Check the number and try again.');
      }
    } catch (error) {
      Alert.alert('OTP', 'Could not send the code. Check your connection and try again.');
    }
  };

  const handleLogin = async () => {
    const digits = mobileNumber.replace(/\D/g, '');
    if (!digits || digits.length < 10) {
      Alert.alert('Phone number', 'Enter the mobile number that is in this phone.');
      return;
    }
    if (!acceptedTerms) {
      Alert.alert('Agreement required', 'Please confirm you are 13 or older and agree to the Terms and Privacy Policy.');
      return;
    }
    setMobileNumber(digits);
    Alert.alert(
      'Confirm your number',
      `We will send a code by SMS to ${countryCode} ${digits}. Is this the number in this phone?`,
      [
        { text: 'Edit', style: 'cancel' },
        { text: 'Yes', onPress: sendCode },
      ]
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      onLayout={onKeyboardLayout}
      style={[styles.container, { paddingTop: insets.top, paddingBottom: keyboardOverlap || Math.max(insets.bottom, 12) }]}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={{ opacity: fadeAnim }}>
          <View style={styles.logoContainer}>
            <View style={styles.logo}>
              <Text style={styles.logoText}>V</Text>
            </View>
          </View>
          
          <Text style={styles.title}>VYMERA</Text>
          <Text style={styles.subtitle}>Secure. Fast. Modern.</Text>
          <View style={styles.ossBadge}>
            <Text style={styles.ossBadgeText}>India's First Open-Source Messenger</Text>
          </View>
        </Animated.View>

        {!!simNote && <Text style={styles.simNote}>{simNote}</Text>}
        {simSlots.length > 1 && (
          <View style={styles.simRow}>
            {simSlots.map((slot) => {
              const on = pickedSlot === slot.slot;
              const label = slot.number || `SIM ${slot.slot}`;
              return (
                <TouchableOpacity
                  key={slot.slot}
                  style={[styles.simChip, on && styles.simChipOn]}
                  onPress={() => chooseSlot(slot)}
                >
                  <Text style={[styles.simChipText, on && styles.simChipTextOn]}>{label}</Text>
                  {!!slot.carrier && (
                    <Text style={[styles.simCarrier, on && styles.simChipTextOn]}>{slot.carrier}</Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.countryCodeInput}
            value={countryCode}
            onChangeText={setCountryCode}
            placeholder="+91"
            keyboardType="phone-pad"
            maxLength={4}
            editable={!numberLocked}
          />
          <TextInput
            style={styles.phoneInput}
            value={mobileNumber}
            onChangeText={(value) => setMobileNumber(value.replace(/\D/g, '').slice(-10))}
            placeholder="Mobile Number"
            keyboardType="phone-pad"
            maxLength={10}
            editable={!numberLocked}
          />
        </View>

        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleLogin}
          disabled={isLoading}
          activeOpacity={0.8}
        >
          <Text style={styles.buttonText}>
            {isLoading ? 'Sending code...' : 'Next'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.agreeRow} onPress={() => setAcceptedTerms((v) => !v)} activeOpacity={0.8}>
          <View style={[styles.checkbox, acceptedTerms && styles.checkboxOn]}>
            {acceptedTerms ? <Text style={styles.checkmark}>✓</Text> : null}
          </View>
          <Text style={styles.termsText}>
          I am 13 or older and agree to the{' '}
          <Text style={{ color: '#00A66B' }} onPress={() => Linking.openURL('https://api.vymera.app/terms')}>
            Terms
          </Text>
          {' '}and{' '}
          <Text style={{ color: '#00A66B' }} onPress={() => Linking.openURL('https://api.vymera.app/privacy')}>
            Privacy Policy
          </Text>
          .
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logo: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#00A66B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  logoText: {
    color: '#fff',
    fontSize: 32,
    fontWeight: 'bold',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#000',
    marginBottom: 4,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#00A66B',
    marginBottom: 12,
    textAlign: 'center',
  },
  ossBadge: {
    backgroundColor: '#E8F5EE',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginBottom: 36,
    borderWidth: 1,
    borderColor: '#00A66B',
  },
  ossBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#007A4D',
    textAlign: 'center',
    letterSpacing: 0.4,
  },
  simNote: { fontSize: 13, color: '#667781', textAlign: 'center', marginBottom: 12, lineHeight: 18 },
  simRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', marginBottom: 12 },
  simChip: { borderWidth: 1, borderColor: '#00A66B', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, marginHorizontal: 4, marginBottom: 8, alignItems: 'center' },
  simChipOn: { backgroundColor: '#00A66B' },
  simChipText: { color: '#00A66B', fontWeight: '700' },
  simChipTextOn: { color: '#fff' },
  simCarrier: { color: '#667781', fontSize: 11, marginTop: 2 },
  inputContainer: {
    flexDirection: 'row',
    marginBottom: 24,
  },
  countryCodeInput: {
    flex: 0.25,
    height: 56,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginRight: 8,
    fontSize: 16,
    backgroundColor: '#f8f8f8',
  },
  phoneInput: {
    flex: 0.75,
    height: 56,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    backgroundColor: '#f8f8f8',
  },
  button: {
    backgroundColor: '#00A66B',
    height: 56,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#00A66B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  buttonDisabled: {
    backgroundColor: '#ccc',
    shadowOpacity: 0,
    elevation: 0,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  agreeRow: { flexDirection: 'row', alignItems: 'flex-start' },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#00A66B',
    marginRight: 10,
    marginTop: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: '#00A66B' },
  checkmark: { color: '#fff', fontSize: 14, fontWeight: '700' },
  termsText: {
    flex: 1,
    fontSize: 12,
    color: '#666',
    lineHeight: 18,
  },
});

export default LoginScreen;
