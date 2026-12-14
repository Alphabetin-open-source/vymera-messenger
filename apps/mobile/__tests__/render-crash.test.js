// Reproduce "Text strings must be rendered within a <Text> component"
// using the REAL ReactNativeRenderer (createTextInstance check runs in jest).
jest.mock('react-native-vector-icons/Ionicons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return (props) => React.createElement(Text, null, props.name || '');
});
jest.mock('react-native-audio-recorder-player', () =>
  jest.fn().mockImplementation(() => ({
    startRecorder: jest.fn().mockResolvedValue(''),
    stopRecorder: jest.fn().mockResolvedValue('file://voice.mp4'),
    startPlayer: jest.fn().mockResolvedValue(''),
    stopPlayer: jest.fn().mockResolvedValue(''),
    addPlayBackListener: jest.fn(),
    removePlayBackListener: jest.fn(),
  }))
);
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: 'images' },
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

const ChatScreen = require('../src/screens/chats/ChatScreen').default;
const ChatsScreen = require('../src/screens/chats/ChatsScreen').default;
const GroupScreen = require('../src/screens/groups/GroupScreen').default;

const user = { _id: 'u1', id: 'u1', fullName: 'Tester', alphaId: 'VC-1' };
const other = { _id: 'u2', id: 'u2', fullName: 'Other', alphaId: 'VC-2' };

const serverMsg = {
  _id: 'm1', id: 'm1', chatId: 'c1', content: 'hello there',
  messageType: 'text', sender: other, senderId: 'u2',
  createdAt: new Date().toISOString(), status: 'delivered', reactions: [],
};

function makeStore() {
  return configureStore({
    reducer: { chat: chatReducer, auth: authReducer, group: groupReducer, call: callReducer, user: userReducer },
    preloadedState: {
      auth: { user, token: 't', isAuthenticated: true, isLoading: false, error: null },
      chat: {
        chats: [{ _id: 'c1', participants: [user, other], lastMessage: serverMsg, unreadCount: {} }],
        messages: { c1: [serverMsg] },
        isLoading: false, error: null, currentChat: null, typingUsers: {},
      },
      group: { groups: [], groupes: [], messages: { g1: [] }, isLoading: false, error: null, currentGroup: null },
      call: { callHistory: [], currentCall: null, isLoading: false, error: null },
      user: { searchResults: [], isLoading: false, error: null },
    },
  });
}

const nav = { setOptions: jest.fn(), navigate: jest.fn(), goBack: jest.fn() };

function renderRaw(element, tag) {
  let err = null;
  try {
    act(() => { ReactNative.render(element, tag); });
  } catch (e) { err = e; }
  return err;
}

test('ChatScreen renders with messages', () => {
  const store = makeStore();
  const err = renderRaw(
    React.createElement(Provider, { store },
      React.createElement(ChatScreen, { route: { params: { chatId: 'c1', otherUser: other } }, navigation: nav })
    ), 1);
  expect(err).toBeNull();
});

test('ChatsScreen renders chat list', () => {
  const store = makeStore();
  const err = renderRaw(
    React.createElement(Provider, { store },
      React.createElement(ChatsScreen, { navigation: nav })
    ), 2);
  expect(err).toBeNull();
});

test('send flow: optimistic temp message + fulfilled replacement', () => {
  const store = makeStore();
  const err1 = renderRaw(
    React.createElement(Provider, { store },
      React.createElement(ChatScreen, { route: { params: { chatId: 'c1' } }, navigation: nav })
    ), 3);
  expect(err1).toBeNull();

  const temp = {
    _id: 'temp-1', content: 'optimistic hi', messageType: 'text',
    sender: user, createdAt: new Date().toISOString(), status: 'sending',
  };
  let err2 = null;
  try {
    act(() => { store.dispatch({ type: 'chat/addMessage', payload: { chatId: 'c1', message: temp } }); });
  } catch (e) { err2 = e; }
  expect(err2).toBeNull();

  const real = { _id: 'm2', chatId: 'c1', content: 'optimistic hi', messageType: 'text', sender: user, senderId: 'u1', createdAt: new Date().toISOString(), status: 'sent', reactions: [] };
  let err3 = null;
  try {
    act(() => { store.dispatch({ type: 'chat/sendMessage/fulfilled', payload: { chatId: 'c1', message: real, tempId: 'temp-1' } }); });
  } catch (e) { err3 = e; }
  expect(err3).toBeNull();
});

test('GroupScreen renders and send message', () => {
  const store = makeStore();
  const err = renderRaw(
    React.createElement(Provider, { store },
      React.createElement(GroupScreen, { route: { params: { groupId: 'g1' } }, navigation: nav })
    ), 4);
  expect(err).toBeNull();
  const gmsg = { _id: 'gm1', groupId: 'g1', content: 'group hi', sender: user, senderId: 'u1', createdAt: new Date().toISOString() };
  let err2 = null;
  try {
    act(() => { store.dispatch({ type: 'group/sendMessage/fulfilled', payload: { groupId: 'g1', message: gmsg } }); });
  } catch (e) { err2 = e; }
  expect(err2).toBeNull();
});
