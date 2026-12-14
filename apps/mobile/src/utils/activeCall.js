// Tracks whether the user is currently inside a call screen so that a
// second incoming call can be auto-rejected with a "busy" reason
// (WhatsApp-style call waiting behaviour).
import AsyncStorage from '@react-native-async-storage/async-storage';

let activeCallId = null;

export const setActiveCall = (callId) => {
  activeCallId = callId;
};

export const getActiveCall = () => activeCallId;

const endedCallIds = new Set();
const ENDED_KEY = '@ended_call_ids';
const MAX_ENDED = 80;
let endedHydrated = false;

const hydrateEnded = async () => {
  if (endedHydrated) return;
  endedHydrated = true;
  try {
    const raw = await AsyncStorage.getItem(ENDED_KEY);
    const list = raw ? JSON.parse(raw) : [];
    (list || []).forEach((id) => endedCallIds.add(String(id)));
  } catch (e) {}
};

const persistEnded = async () => {
  try {
    const list = Array.from(endedCallIds).slice(-MAX_ENDED);
    await AsyncStorage.setItem(ENDED_KEY, JSON.stringify(list));
  } catch (e) {}
};

hydrateEnded();

export const markCallEnded = (callId) => {
  if (!callId) return;
  endedCallIds.add(String(callId));
  persistEnded();
  try {
    const { NativeModules } = require('react-native');
    NativeModules.VymeraWake?.rememberEndedCall?.(String(callId));
  } catch (e) {}
};

export const wasCallEnded = (callId) => endedCallIds.has(String(callId || ''));

let answerFn = null;

export const setIncomingAnswer = (fn) => {
  answerFn = fn;
};

export const runIncomingAnswer = () => {
  if (!answerFn) return false;
  answerFn();
  return true;
};

/** Ignore call invites older than this (stale push / alert queue). */
export const CALL_INVITE_MAX_AGE_MS = 45 * 1000;

export const isStaleCallInvite = (createdAt) => {
  // No timestamp means a late replay — do not ring it.
  if (createdAt == null || createdAt === '') return true;
  const ts = typeof createdAt === 'number' ? createdAt : Number(createdAt);
  if (!Number.isFinite(ts) || ts <= 0) return true;
  return Date.now() - ts > CALL_INVITE_MAX_AGE_MS;
};
