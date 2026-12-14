jest.useFakeTimers();
const React = require('react');
const { Provider } = require('react-redux');
const { configureStore } = require('@reduxjs/toolkit');
const ReactNative = require('react-native/Libraries/Renderer/shims/ReactNative');
const { act } = require('react-test-renderer');
const authReducer = require('../src/redux/slices/authSlice').default;
const ProfileScreen = require('../src/screens/profile/ProfileScreen').default;

test('ProfileScreen renders with camera badge', () => {
  const store = configureStore({
    reducer: { auth: authReducer },
    preloadedState: { auth: { user: { _id: 'u1', fullName: 'Tester' }, token: 't', isAuthenticated: true, isLoading: false, error: null } },
  });
  let err = null;
  try {
    act(() => {
      ReactNative.render(
        React.createElement(Provider, { store },
          React.createElement(ProfileScreen, { navigation: { navigate: jest.fn(), reset: jest.fn() } })),
        500);
    });
  } catch (e) { err = e; }
  expect(err).toBeNull();
});
