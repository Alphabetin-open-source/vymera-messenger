import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDispatch, useSelector } from 'react-redux';
import { verifyOTPAsync, sendOTPAsync } from '../../redux/slices/authSlice';
import { assertSimMatches } from '../../utils/simNumber';
import deviceService from '../../services/deviceService';
import { useKeyboardOverlap } from '../../utils/keyboardInset';

const OTPScreen = ({ route, navigation }) => {
  const { countryCode, mobileNumber } = route.params;
  const insets = useSafeAreaInsets();
  const { inset: keyboardOverlap, onLayout: onKeyboardLayout } = useKeyboardOverlap();
  const [digits, setDigits] = useState(['', '', '', '']);
  const [timer, setTimer] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const inputs = useRef([]);
  const verifying = useRef(false);

  const dispatch = useDispatch();
  const { isLoading } = useSelector((state) => state.auth);
  const otp = digits.join('');

  React.useEffect(() => {
    const focusTimer = setTimeout(() => inputs.current[0]?.focus(), 250);
    return () => clearTimeout(focusTimer);
  }, []);

  React.useEffect(() => {
    if (canResend) return undefined;
    const started = Date.now();
    const interval = setInterval(() => {
      const left = Math.max(0, 60 - Math.floor((Date.now() - started) / 1000));
      setTimer(left);
      if (left <= 0) {
        clearInterval(interval);
        setCanResend(true);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [canResend]);

  const applyDigits = (raw, startIndex) => {
    const chars = String(raw || '').replace(/\D/g, '').slice(0, 4 - startIndex).split('');
    if (!chars.length) return;
    const next = [...digits];
    chars.forEach((char, offset) => {
      next[startIndex + offset] = char;
    });
    setDigits(next);
    const focusAt = Math.min(startIndex + chars.length, 3);
    inputs.current[focusAt]?.focus();
    if (next.join('').length === 4) handleVerifyOTP(next.join(''));
  };

  const handleVerifyOTP = async (code) => {
    const value = code || otp;
    if (value.length !== 4) {
      Alert.alert('OTP', 'Please enter the 4-digit code');
      return;
    }
    if (verifying.current) return;
    const sim = await assertSimMatches(countryCode, mobileNumber);
    if (!sim.ok) {
      Alert.alert('SIM required', sim.reason);
      return;
    }

    verifying.current = true;
    try {
      const info = await deviceService.getDeviceInfo();
      const result = await dispatch(verifyOTPAsync({
        countryCode,
        mobileNumber,
        otp: value,
        device: {
          deviceId: info.deviceId,
          deviceName: info.deviceName || info.model,
          platform: info.platform,
          deviceModel: info.model,
          osVersion: info.osVersion,
          appVersion: info.appVersion,
        },
      }));
      if (result.type === 'auth/verifyOTP/fulfilled') {
        navigation.replace('Permissions', {
          needsProfile: !!result.payload.user.needsProfile,
        });
      } else if (result.type === 'auth/verifyOTP/rejected') {
        setDigits(['', '', '', '']);
        inputs.current[0]?.focus();
        Alert.alert('OTP', result.payload || 'That code is not correct. Try again.');
      }
    } catch (error) {
      setDigits(['', '', '', '']);
      Alert.alert('OTP', 'Could not verify the code. Try again.');
    } finally {
      verifying.current = false;
    }
  };

  const handleResendOTP = async () => {
    const sim = await assertSimMatches(countryCode, mobileNumber);
    if (!sim.ok) {
      Alert.alert('SIM required', sim.reason);
      return;
    }
    const result = await dispatch(sendOTPAsync({ countryCode, mobileNumber }));
    if (result.type === 'auth/sendOTP/fulfilled') {
      setTimer(60);
      setCanResend(false);
      setDigits(['', '', '', '']);
      inputs.current[0]?.focus();
    } else if (result.type === 'auth/sendOTP/rejected') {
      Alert.alert('OTP', result.payload || 'Could not resend the code');
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      onLayout={onKeyboardLayout}
      style={[styles.container, { paddingTop: insets.top, paddingBottom: keyboardOverlap || Math.max(insets.bottom, 16) }]}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.icon}>
          <Text style={styles.iconText}>SMS</Text>
        </View>
        <Text style={styles.title}>Verify this phone</Text>
        <Text style={styles.subtitle}>Waiting for the 4-digit SMS sent to</Text>
        <Text style={styles.phoneNumber}>{countryCode} {mobileNumber}</Text>

        <View style={styles.boxes}>
          {digits.map((digit, index) => (
            <TextInput
              key={index}
              ref={(node) => { inputs.current[index] = node; }}
              style={[styles.box, digit ? styles.boxFilled : null]}
              value={digit}
              onChangeText={(text) => {
                if (text.length > 1) {
                  applyDigits(text, index);
                  return;
                }
                const char = text.replace(/\D/g, '').slice(-1);
                const next = [...digits];
                next[index] = char;
                setDigits(next);
                if (char && index < 3) inputs.current[index + 1]?.focus();
                if (next.join('').length === 4) handleVerifyOTP(next.join(''));
              }}
              onKeyPress={({ nativeEvent }) => {
                if (nativeEvent.key === 'Backspace' && !digits[index] && index > 0) {
                  inputs.current[index - 1]?.focus();
                }
              }}
              keyboardType="number-pad"
              maxLength={index === 0 ? 4 : 1}
              autoComplete={index === 0 ? 'sms-otp' : 'off'}
              textContentType={index === 0 ? 'oneTimeCode' : 'none'}
              importantForAutofill={index === 0 ? 'yes' : 'noExcludeDescendants'}
              autoCorrect={false}
              textAlign="center"
              selectTextOnFocus
              caretHidden
            />
          ))}
        </View>

        <TouchableOpacity
          style={[styles.button, (isLoading || otp.length !== 4) && styles.buttonDisabled]}
          onPress={handleVerifyOTP}
          disabled={isLoading || otp.length !== 4}
        >
          <Text style={styles.buttonText}>
            {isLoading ? 'Verifying...' : 'Verify'}
          </Text>
        </TouchableOpacity>

        {canResend ? (
          <TouchableOpacity onPress={handleResendOTP} style={styles.resendBtn}>
            <Text style={styles.resendText}>Resend OTP</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.timerText}>Resend OTP in {timer}s</Text>
        )}

        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Change number</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  icon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#00A66B',
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  iconText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  title: { fontSize: 26, fontWeight: '700', color: '#111', textAlign: 'center' },
  subtitle: { fontSize: 14, color: '#666', textAlign: 'center', marginTop: 8 },
  phoneNumber: {
    fontSize: 16,
    fontWeight: '700',
    color: '#00A66B',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 28,
  },
  boxes: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 28 },
  box: {
    width: 64,
    height: 64,
    borderWidth: 1.5,
    borderColor: '#d9d9d9',
    borderRadius: 12,
    backgroundColor: '#f8f8f8',
    fontSize: 26,
    fontWeight: '700',
    color: '#111',
  },
  boxFilled: { borderColor: '#00A66B', backgroundColor: '#fff' },
  button: {
    backgroundColor: '#00A66B',
    height: 56,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  buttonDisabled: { backgroundColor: '#b7e0cf' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  resendBtn: { paddingVertical: 8 },
  resendText: { fontSize: 15, color: '#00A66B', textAlign: 'center', fontWeight: '700' },
  timerText: { fontSize: 14, color: '#888', textAlign: 'center', paddingVertical: 8 },
  backBtn: { paddingVertical: 12 },
  backText: { fontSize: 14, color: '#666', textAlign: 'center' },
});

export default OTPScreen;
