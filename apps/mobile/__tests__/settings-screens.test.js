jest.useFakeTimers();
const React = require('react');
const { Provider } = require('react-redux');
const { configureStore } = require('@reduxjs/toolkit');
const ReactNative = require('react-native/Libraries/Renderer/shims/ReactNative');
const { act } = require('react-test-renderer');
const chatReducer = require('../src/redux/slices/chatSlice').default;
const authReducer = require('../src/redux/slices/authSlice').default;
const groupReducer = require('../src/redux/slices/groupSlice').default;

jest.mock('../src/services/userService', () => ({
  updatePrivacySettings: jest.fn().mockResolvedValue({}),
  getDevices: jest.fn().mockResolvedValue({ devices: [] }),
  removeDevice: jest.fn().mockResolvedValue({}),
}));
jest.mock('../src/services/deviceService', () => ({
  __esModule: true,
  default: { getDeviceId: jest.fn().mockResolvedValue('dev-1'), getDeviceInfo: jest.fn().mockResolvedValue({ deviceId: 'dev-1' }) },
}));
jest.mock('../src/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn().mockResolvedValue({ backup: null }), post: jest.fn().mockResolvedValue({}) },
  API_URLS: ['https://api.vymera.app/api'],
}));

const screens = {
  Privacy: require('../src/screens/settings/PrivacySettingsScreen').default,
  Security: require('../src/screens/settings/SecuritySettingsScreen').default,
  Notifications: require('../src/screens/settings/NotificationSettingsScreen').default,
  Backup: require('../src/screens/settings/BackupScreen').default,
  Help: require('../src/screens/settings/HelpScreen').default,
  About: require('../src/screens/settings/AboutScreen').default,
};

const store = configureStore({
  reducer: { chat: chatReducer, auth: authReducer, group: groupReducer },
  preloadedState: {
    auth: { user: { _id: 'u1', fullName: 'Tester' }, isAuthenticated: true },
    chat: { chats: [], messages: {} },
    group: { groups: [], messages: {} },
  },
});
const nav = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true };

for (const [name, Cmp] of Object.entries(screens)) {
  test(`${name} screen renders`, () => {
    let err = null;
    try {
      act(() => {
        ReactNative.render(
          React.createElement(Provider, { store }, React.createElement(Cmp, { navigation: nav })),
          600);
      });
    } catch (e) { err = e; }
    expect(err).toBeNull();
  });
}
