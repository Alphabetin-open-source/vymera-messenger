jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// useIsFocused needs a NavigationContainer — tests render screens raw.
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const nav = {
    navigate: jest.fn(),
    goBack: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    reset: jest.fn(),
    pop: jest.fn(),
    popToTop: jest.fn(),
    setOptions: jest.fn(),
    setParams: jest.fn(),
    canGoBack: jest.fn(() => true),
    isFocused: jest.fn(() => true),
    addListener: jest.fn(() => jest.fn()),
    removeListener: jest.fn(),
    dispatch: jest.fn(),
    getState: jest.fn(() => ({ routes: [] })),
  };
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => nav,
    useRoute: () => ({ params: {}, key: 'test', name: 'Test' }),
    useFocusEffect: (cb) => {
      // Run the focus callback once on mount — calling it during render
      // (as a bare cb()) causes setState-during-render loops.
      const React = require('react');
      const ref = React.useRef(cb);
      ref.current = cb;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      React.useEffect(() => { ref.current(); }, []);
    },
    useNavigationState: (sel) => sel({ routes: [] }),
    NavigationContainer: ({ children }) => children,
    createNavigationContainerRef: () => ({ current: null, navigate: jest.fn(), isReady: () => false }),
  };
});

// expo-av pulls native views (ExpoVideoView) — stub it for all suites.
jest.mock('expo-av', () => ({
  Audio: {
    setAudioModeAsync: jest.fn().mockResolvedValue(true),
    Sound: {
      createAsync: jest.fn().mockResolvedValue({
        sound: { setOnPlaybackStatusUpdate: jest.fn(), unloadAsync: jest.fn() },
      }),
    },
  },
  Video: () => null,
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn().mockResolvedValue({ canceled: true, assets: [] }),
}));

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  getCurrentPositionAsync: jest.fn().mockResolvedValue({
    coords: { latitude: 28.6, longitude: 77.2 },
  }),
  Accuracy: { Balanced: 3 },
}));

jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: jest.fn().mockResolvedValue('id'),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(true),
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: 't' }),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { MAX: 5 },
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwake: jest.fn(),
  deactivateKeepAwake: jest.fn(),
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => {}), fetch: jest.fn().mockResolvedValue({ isConnected: true }) },
}));

jest.mock('expo-device', () => ({
  modelName: 'Jest Phone',
  deviceName: 'Jest Phone',
  osVersion: '14',
}));

jest.mock('expo-file-system', () => ({
  cacheDirectory: 'file:///tmp/',
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  readAsStringAsync: jest.fn().mockResolvedValue('{}'),
}));

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///tmp/',
  documentDirectory: 'file:///tmp/',
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  readAsStringAsync: jest.fn().mockResolvedValue('{}'),
  getInfoAsync: jest.fn().mockResolvedValue({ exists: false }),
  makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn().mockResolvedValue({ granted: false }),
    createFileAsync: jest.fn().mockResolvedValue('file:///tmp/x'),
    writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { version: '1.0.0', extra: { apiUrl: 'http://localhost:5000/api' } },
    manifest: {},
    deviceYearClass: 2020,
  },
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
  shareAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  getItemAsync: jest.fn().mockResolvedValue(null),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn().mockResolvedValue({ canceled: true }),
  launchCameraAsync: jest.fn().mockResolvedValue({ canceled: true }),
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  MediaTypeOptions: { Images: 'Images', Videos: 'Videos', All: 'All' },
}));

// Vector icons resolve to .ttf font files Jest can't parse — stub them.
jest.mock('react-native-vector-icons/Ionicons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const MockIcon = (props) => React.createElement(Text, null, props.name || '');
  MockIcon.displayName = 'Icon';
  return MockIcon;
});

// Native in-call audio manager — stub for all suites.
jest.mock('react-native-background-actions', () => ({
  __esModule: true,
  default: {
    start: jest.fn().mockResolvedValue(true),
    stop: jest.fn().mockResolvedValue(true),
    isRunning: jest.fn().mockReturnValue(false),
  },
}));

jest.mock('react-native-incall-manager', () => ({
  __esModule: true,
  default: {
    start: jest.fn(), stop: jest.fn(),
    startRingtone: jest.fn(), stopRingtone: jest.fn(),
    startRingback: jest.fn(), stopRingback: jest.fn(),
    setSpeakerphoneOn: jest.fn(), setMicrophoneMute: jest.fn(),
    chooseAudioRoute: jest.fn(), setKeepScreenOn: jest.fn(),
    turnScreenOn: jest.fn(),
  },
}));

// Make <Text> produce an 'RCTVirtualText' host node so the renderer's
// isInAParentText check behaves like production (strings only legal under Text).
jest.mock('react-native/Libraries/Text/Text', () => {
  const React = require('react');
  class MockText extends React.Component {
    render() {
      return React.createElement('RCTVirtualText', this.props, this.props.children);
    }
  }
  MockText.displayName = 'Text';
  // RN's index.js reads `.default` off this module — expose it.
  return { __esModule: true, default: MockText };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  return {
    useSafeAreaInsets: () => insets,
    SafeAreaProvider: ({ children }) => children,
    SafeAreaView: ({ children }) => children,
    initialWindowMetrics: { insets, frame: { x: 0, y: 0, width: 390, height: 844 } },
  };
});

jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  const { View } = require('react-native');
  const chainable = () => {
    const c = {};
    ['onBegin', 'onStart', 'onUpdate', 'onEnd', 'onFinalize', 'onChange', 'enabled', 'minPointers', 'maxPointers', 'minDistance', 'activeOffsetX', 'activeOffsetY', 'failOffsetX', 'failOffsetY', 'shouldCancelWhenOutside', 'hitSlop', 'simultaneousWithExternalGesture', 'requireExternalGestureToFail', 'blocksHandlers', 'cancelsTouchesInView', 'numberOfTaps', 'maxDurationMs', 'minDurationMs', 'runOnJS'].forEach((k) => { c[k] = () => c; });
    return c;
  };
  const Tap = (props) => React.createElement(View, props, props.children);
  const Passthrough = (props) => React.createElement(View, props, props.children);
  return {
    GestureHandlerRootView: Passthrough,
    GestureDetector: Passthrough,
    Tap,
    TouchableOpacity: Tap,
    TouchableHighlight: Passthrough,
    TouchableWithoutFeedback: Passthrough,
    RectButton: Passthrough,
    BorderlessButton: Passthrough,
    Pan: chainable,
    Pinch: chainable,
    Rotation: chainable,
    LongPress: chainable,
    Fling: chainable,
    NativeViewGestureHandler: Passthrough,
    State: { UNDETERMINED: 0, FAILED: 1, BEGAN: 2, CANCELLED: 3, ACTIVE: 4, END: 5 },
    Directions: {},
  };
});

// RN 0.81 ships the renderer shim as an ES module — `require()` yields
// { default: renderer } under babel-jest, breaking tests that call
// ReactNative.render directly. Unwrap the default export.
jest.mock('react-native/Libraries/Renderer/shims/ReactNative', () => {
  const actual = jest.requireActual(
    'react-native/Libraries/Renderer/shims/ReactNative'
  );
  const renderer = actual.default || actual;
  // RN internals read `.default.unstable_batchedUpdates` while tests call
  // `.render` on the module itself — point default back at the renderer.
  if (!renderer.default) renderer.default = renderer;
  return renderer;
});

// In-app camera pulls expo-camera → expo-modules-core native EventEmitter,
// which doesn't exist in Jest. Stub the camera surface the app uses.
jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: true }, jest.fn()],
  useMicrophonePermissions: () => [{ granted: true }, jest.fn()],
}));

// Register host view configs for native names used by the app so the
// renderer doesn't die with "View config getter callback" errors.
const Registry = require('react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry');
const NAMES = [
  'View', 'RCTView', 'RCTVirtualText', 'RCTText', 'RCTRawText', 'RCTScrollView',
  'AndroidTextInput', 'RCTSinglelineTextInputView', 'RCTMultilineTextInputView',
  'Image', 'RCTImageView', 'RCTRefreshControl', 'AndroidSwipeRefreshLayout',
  'Modal', 'RCTModalHostView', 'KeyboardAvoidingView', 'Switch', 'RCTSwitch',
  'RCTActivityIndicatorView', 'ActivityIndicator', 'ProgressBar',
  'AndroidDrawerLayout', 'Text', 'SafeAreaView', 'RCTSafeAreaView',
  'TextInput', 'RCTTextInput', 'ScrollView', 'FlatList', 'SectionList',
  'VirtualizedList', 'TouchableOpacity', 'TouchableHighlight', 'Pressable',
  'RCTTouchableOpacity', 'AndroidProgressBar', 'SwipeRefreshLayout',
];
for (const n of NAMES) {
  try {
    Registry.register(n, () => ({
      uiViewClassName: n,
      bubblingEventTypes: {},
      directEventTypes: {},
      validAttributes: {},
    }));
  } catch (e) { /* already registered */ }
}
