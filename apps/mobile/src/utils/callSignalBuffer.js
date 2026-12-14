// Offers and network paths that arrive before the call screen is ready
// (while the phone is still ringing) are kept here and applied the
// moment the call connects. Dropping them is what left calls on Connecting.
const buffers = {};

export const pushCallSignal = (callId, signal) => {
  if (!callId || !signal) return;
  if (!buffers[callId]) buffers[callId] = [];
  const list = buffers[callId];
  const key = signal.type + ':' + (signal.sdp || signal.candidate?.candidate || '');
  if (list.some((item) => item.key === key)) return;
  list.push({ key, signal });
  if (list.length > 100) list.shift();
};

export const takeCallSignals = (callId) => {
  // Do not wipe here — CallScreen drains during Incoming→Call handoff and
  // again after media-ready; wiping early dropped the second apply.
  const list = buffers[callId] || [];
  return list.map((item) => item.signal);
};

export const clearCallSignals = (callId) => {
  if (callId) delete buffers[callId];
};
