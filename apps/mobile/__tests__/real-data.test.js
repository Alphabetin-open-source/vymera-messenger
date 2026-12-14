jest.mock('react-native-vector-icons/Ionicons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return (props) => React.createElement(Text, null, props.name || '');
});
jest.mock('react-native-audio-recorder-player', () =>
  jest.fn().mockImplementation(() => ({
    startRecorder: jest.fn(), stopRecorder: jest.fn().mockResolvedValue('x'),
    startPlayer: jest.fn(), stopPlayer: jest.fn(),
    addPlayBackListener: jest.fn(), removePlayBackListener: jest.fn(),
  }))
);
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), MediaTypeOptions: { Images: 'i' } }));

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

const real = require('./real-state.json');

const store = configureStore({
  reducer: { chat: chatReducer, auth: authReducer, group: groupReducer, call: callReducer, user: userReducer },
  preloadedState: {
    auth: { user: real.user, token: 't', isAuthenticated: true, isLoading: false, error: null },
    chat: {
      chats: real.chats,
      messages: { [real.chatId]: real.messages },
      isLoading: false, error: null, currentChat: null, typingUsers: {},
    },
    group: { groups: [], groupes: [], messages: {}, isLoading: false, error: null, currentGroup: null },
    call: { callHistory: [], currentCall: null, isLoading: false, error: null },
    user: { searchResults: [], isLoading: false, error: null },
  },
});
const nav = { setOptions: jest.fn(), navigate: jest.fn(), goBack: jest.fn() };

function R(el, tag) {
  let err = null;
  try { act(() => { ReactNative.render(el, tag); }); } catch (e) { err = e; }
  return err;
}

test('ChatsScreen with REAL live data', () => {
  const err = R(React.createElement(Provider, { store }, React.createElement(ChatsScreen, { navigation: nav })), 300);
  expect(err).toBeNull();
});

test('ChatScreen with REAL live messages + optimistic send + socket echo', () => {
  const err1 = R(React.createElement(Provider, { store },
    React.createElement(ChatScreen, { route: { params: { chatId: real.chatId } }, navigation: nav })), 301);
  expect(err1).toBeNull();

  // optimistic temp message exactly like handleSendMessage builds it
  const temp = { _id: 'temp-real', content: 'test msg', messageType: 'text', sender: real.user, createdAt: new Date().toISOString(), status: 'sending', encrypted: undefined };
  let e2 = null;
  try { act(() => { store.dispatch({ type: 'chat/addMessage', payload: { chatId: real.chatId, message: temp } }); }); } catch (e) { e2 = e; }
  expect(e2).toBeNull();

  // socket 'new-message' echo — server emits {chatId, message}
  const echo = { _id: 'm-echo', chatId: real.chatId, content: 'test msg', messageType: 'text', senderId: real.user._id, sender: real.user, createdAt: new Date().toISOString(), status: 'sent', reactions: [], encrypted: 0 };
  let e3 = null;
  try { act(() => { store.dispatch({ type: 'chat/addMessage', payload: { chatId: real.chatId, message: echo } }); }); } catch (e) { e3 = e; }
  expect(e3).toBeNull();

  // REST fulfilled — replace temp, append real
  let e4 = null;
  try { act(() => { store.dispatch({ type: 'chat/sendMessage/fulfilled', payload: { chatId: real.chatId, message: echo, tempId: 'temp-real' } }); }); } catch (e) { e4 = e; }
  expect(e4).toBeNull();
});
