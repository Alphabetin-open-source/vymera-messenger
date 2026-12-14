// Safe wrapper around the native VymeraWake module — turns the screen
// on for incoming messages/calls and posts the incoming-call
// full-screen-intent notification (the reliable way to wake a locked
// device, same as WhatsApp/Signal).
import { NativeModules, Platform } from 'react-native';

const mod = NativeModules.VymeraWake;

export const wakeScreen = (seconds = 10) => {
  try {
    if (Platform.OS === 'android') mod?.wakeScreen(seconds);
  } catch (e) {}
};

export const openIncomingScreen = (callId, callerId, callerName, callType) => {
  try {
    if (Platform.OS === 'android') {
      mod?.openIncomingScreen?.(callId || 'call', callerId || '', callerName || 'Vymera', callType || 'audio');
    }
  } catch (e) {}
};

export const showIncomingCallAlert = (callId, callerId, callerName, callType) => {
  try {
    if (Platform.OS === 'android') {
      mod?.showIncomingCall(
        callId || 'call',
        callerId || '',
        callerName || 'Vymera',
        callType || 'audio',
      );
    }
  } catch (e) {}
};

export const dismissIncomingCallAlert = (callId) => {
  try {
    // Same coercion as showIncomingCallAlert — empty callId must cancel id for "call".
    if (Platform.OS === 'android') mod?.dismissIncomingCall(callId || 'call');
  } catch (e) {}
};

export const isDeviceLocked = async () => {
  try {
    if (Platform.OS !== 'android' || !mod?.isDeviceLocked) return false;
    return await mod.isDeviceLocked();
  } catch (e) {
    return false;
  }
};

export const releaseWake = () => {
  try {
    if (Platform.OS === 'android') mod?.releaseWake();
  } catch (e) {}
};

export const leaveLockScreen = () => {
  try {
    if (Platform.OS === 'android') mod?.leaveIfLocked?.();
  } catch (e) {}
  // OEM keyguard can ignore the first clear — retry so we never stick
  // on a green/call overlay after hang-up (WhatsApp pickup/drop).
  try {
    if (Platform.OS === 'android' && mod?.leaveIfLocked) {
      setTimeout(() => { try { mod.leaveIfLocked(); } catch (e) {} }, 350);
      setTimeout(() => { try { mod.leaveIfLocked(); } catch (e) {} }, 900);
    }
  } catch (e) {}
};
