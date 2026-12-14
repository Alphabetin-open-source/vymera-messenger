import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

const onlyDigits = (value) => String(value || '').replace(/\D/g, '');
const tail = (value) => onlyDigits(value).slice(-10);

export async function readSim() {
  if (Platform.OS !== 'android') return { present: true, numbers: [], slots: [] };
  if (!NativeModules.SimModule?.getSimInfo) {
    return { present: true, numbers: [], slots: [], unreadable: true };
  }
  try {
    await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
      'android.permission.READ_PHONE_NUMBERS',
    ]);
  } catch (e) {}

  try {
    const info = await NativeModules.SimModule.getSimInfo();
    const slots = (info?.slots || [])
      .map((slot) => {
        const number = tail(slot?.number);
        return {
          slot: Number(slot?.slot) || 0,
          carrier: String(slot?.carrier || ''),
          number: number.length === 10 ? number : '',
        };
      })
      .sort((a, b) => a.slot - b.slot);
    const numbers = [...new Set([
      ...slots.map((slot) => slot.number),
      ...(info?.numbers || []).map(tail),
    ].filter((d) => d.length === 10))];
    return {
      present: !!info?.present,
      numbers,
      slots,
      hiddenSlot: slots.some((slot) => !slot.number),
      unreadable: false,
    };
  } catch (e) {
    // A radio error must not look like "no SIM" and block the code.
    return { present: true, numbers: [], slots: [], unreadable: true };
  }
}

// Block only when this phone positively has no SIM, or it shows a
// different number. Indian SIMs often hide the number. That is not a
// failure: the SMS still goes to the number the user confirms.
export async function assertSimMatches(countryCode, mobileNumber, options = {}) {
  if (Platform.OS !== 'android') return { ok: true };
  const sim = await readSim();
  if (!sim.present) {
    if (options.allowUnreadable || sim.unreadable) return { ok: true };
    return {
      ok: false,
      reason: 'This phone has no SIM. Put the SIM in this phone, then request the code.',
    };
  }
  if (!sim.numbers.length || sim.unreadable || sim.hiddenSlot) {
    return { ok: true, hidden: true };
  }

  const wanted = tail(mobileNumber);
  if (wanted.length === 10 && sim.numbers.some((n) => n === wanted)) {
    return { ok: true, numbers: sim.numbers };
  }
  const shown = sim.numbers.map((n) => `+${onlyDigits(countryCode) || '91'} ${n}`).join(' or ');
  return {
    ok: false,
    reason: `This phone shows SIM ${shown}. Request the code for that number.`,
  };
}
