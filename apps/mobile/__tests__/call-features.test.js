jest.useFakeTimers();
jest.mock('react-native-vector-icons/Ionicons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return (props) => React.createElement(Text, null, props.name || '');
});
jest.mock('react-native-linear-gradient', () => {
  const React = require('react');
  const { View } = require('react-native');
  return (props) => React.createElement(View, props, props.children);
});
jest.mock('react-native-audio-recorder-player', () =>
  jest.fn().mockImplementation(() => ({
    startRecorder: jest.fn(), stopRecorder: jest.fn(),
    startPlayer: jest.fn(), stopPlayer: jest.fn(),
    addPlayBackListener: jest.fn(), removePlayBackListener: jest.fn(),
  }))
);
jest.mock('../src/services/webrtcService', () => ({
  __esModule: true,
  default: {
    setup: jest.fn().mockResolvedValue(true),
    close: jest.fn(), on: jest.fn(), emit: jest.fn(), off: jest.fn(),
    setMicEnabled: jest.fn(), setCameraEnabled: jest.fn(), switchCamera: jest.fn(),
    makeOffer: jest.fn().mockResolvedValue(undefined),
    replayOffer: jest.fn(),
    handleSignal: jest.fn(),
    restartIce: jest.fn().mockResolvedValue(undefined),
    setRemoteEnabled: jest.fn(),
    hasRemoteDescription: false,
    pc: null,
    localStream: null, remoteStream: null,
    screenListening: false,
    holdSignals: false,
  },
  loadWebRTC: () => null,
}));

const React = require('react');
const { Provider } = require('react-redux');
const { configureStore } = require('@reduxjs/toolkit');
const ReactNative = require('react-native/Libraries/Renderer/shims/ReactNative');
const { act } = require('react-test-renderer');
const chatReducer = require('../src/redux/slices/chatSlice').default;
const authReducer = require('../src/redux/slices/authSlice').default;
const groupReducer = require('../src/redux/slices/groupSlice').default;
const callReducer = require('../src/redux/slices/callSlice').default;
const userReducer = require('../src/redux/slices/userSlice').default;

const CallScreen = require('../src/screens/calls/CallScreen').default;
const IncomingCallScreen = require('../src/screens/calls/IncomingCallScreen').default;
const MessageSoundListener = require('../src/components/MessageSoundListener').default;

const user = { _id: 'u1', id: 'u1', fullName: 'Tester' };
const store = configureStore({
  reducer: { chat: chatReducer, auth: authReducer, group: groupReducer, call: callReducer, user: userReducer },
  preloadedState: {
    auth: { user, token: 't', isAuthenticated: true, isLoading: false, error: null },
    chat: { chats: [], messages: {}, isLoading: false, error: null, currentChat: null, typingUsers: {} },
    group: { groups: [], groupes: [], messages: {}, isLoading: false, error: null, currentGroup: null },
    call: { callHistory: [], currentCall: null, isLoading: false, error: null },
    user: { searchResults: [], isLoading: false, error: null },
  },
});
const nav = { setOptions: jest.fn(), navigate: jest.fn(), replace: jest.fn(), goBack: jest.fn(), canGoBack: () => true };

function R(el, tag) {
  let err = null;
  try { act(() => { ReactNative.render(el, tag); }); } catch (e) { err = e; }
  return err;
}

test('CallScreen (audio caller) mounts with speaker toggle', async () => {
  const err = R(React.createElement(Provider, { store },
    React.createElement(CallScreen, {
      route: { params: { callId: 'c1', peerId: 'u2', peerName: 'Bob', callType: 'audio', isCaller: true } },
      navigation: nav,
    })), 400);
  await act(async () => {});
  expect(err).toBeNull();
});

test('CallScreen (video caller) mounts — speaker auto-on', async () => {
  const ICM = require('react-native-incall-manager').default;
  const err = R(React.createElement(Provider, { store },
    React.createElement(CallScreen, {
      route: { params: { callId: 'c2', peerId: 'u2', peerName: 'Bob', callType: 'video', isCaller: true } },
      navigation: nav,
    })), 401);
  await act(async () => {});
  expect(err).toBeNull();
  expect(ICM.setSpeakerphoneOn).toHaveBeenCalledWith(true);
});

test('IncomingCallScreen mounts and rings', () => {
  const ICM = require('react-native-incall-manager').default;
  const err = R(React.createElement(Provider, { store },
    React.createElement(IncomingCallScreen, {
      route: { params: { callId: 'c3', callerId: 'u2', callerName: 'Bob', callType: 'audio' } },
      navigation: nav,
    })), 402);
  expect(err).toBeNull();
  // Ringtone now plays through the native VymeraWake module; ICM only
  // wakes the screen and holds it on while ringing.
  expect(ICM.turnScreenOn).toHaveBeenCalled();
  expect(ICM.setKeepScreenOn).toHaveBeenCalledWith(true);
});

test('MessageSoundListener mounts', () => {
  const err = R(React.createElement(Provider, { store }, React.createElement(MessageSoundListener, {})), 403);
  expect(err).toBeNull();
});
