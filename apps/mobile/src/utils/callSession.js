// Holds the currently active call so it survives navigation.
// When the user presses back during a call, the WebRTC peer
// connection and audio session keep running here; an
// OngoingCallBar lets them return to the call screen.
let session = null;
const listeners = new Set();

export const getCallSession = () => session;

export const setCallSession = (s) => {
  session = s;
  listeners.forEach((cb) => cb(session));
};

export const updateCallSession = (patch) => {
  if (!session) return;
  session = { ...session, ...patch };
  listeners.forEach((cb) => cb(session));
};

export const clearCallSession = () => {
  session = null;
  listeners.forEach((cb) => cb(null));
};

export const subscribeCallSession = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
