import 'react-native-get-random-values';
import React, { useEffect, useRef } from 'react';
import { AppState, Linking, NativeModules, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer } from '@react-navigation/native';
import { Provider as ReduxProvider } from 'react-redux';
import { store } from './src/redux/store';
import AppNavigator from './src/navigation/AppNavigator';
import { navigationRef, openConversation, flushPendingNavigation } from './src/navigation/navigationRef';
import { openInviteUrl, isVymeraInviteUrl } from './src/utils/inviteLinks';
import { SocketProvider } from './src/context/SocketContext';
import { NotificationProvider } from './src/context/NotificationContext';
import ErrorBoundary from './src/components/ErrorBoundary';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { DarkTheme, DefaultTheme } from '@react-navigation/native';

// Surface fatal JS errors in logs instead of silently dying to a white screen.
// ErrorUtils lives on the RN global object, not as a react-native named export.
const defaultHandler = global.ErrorUtils?.getGlobalHandler?.();
global.ErrorUtils?.setGlobalHandler?.((error, isFatal) => {
  console.error(`Global ${isFatal ? 'fatal' : ''} error:`, error);
  defaultHandler?.(error, isFatal);
});

async function consumeNativeLaunchExtras() {
  if (Platform.OS !== 'android') return;
  try {
    const extras = await NativeModules.VymeraWake?.consumeLaunchExtras?.();
    if (extras) openConversation(extras);
  } catch (e) {}
}

async function handleIncomingUrl(url) {
  if (!url) return;
  if (isVymeraInviteUrl(url)) {
    await openInviteUrl(url);
    return;
  }
}

function RootNavigation() {
  const { isDark, colors } = useTheme();
  const readyRef = useRef(false);
  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: '#00A66B',
      background: colors.bg,
      card: colors.card,
      text: colors.text,
      border: colors.border,
    },
  };

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && readyRef.current) {
        consumeNativeLaunchExtras();
        flushPendingNavigation();
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    Linking.getInitialURL().then(handleIncomingUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => {
      handleIncomingUrl(url);
    });
    return () => sub.remove();
  }, []);

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      onReady={() => {
        readyRef.current = true;
        consumeNativeLaunchExtras();
        flushPendingNavigation();
      }}
    >
      <AppNavigator />
      <StatusBar style={isDark ? 'light' : 'light'} />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ReduxProvider store={store}>
        <ThemeProvider>
          <SocketProvider>
            <NotificationProvider>
              <RootNavigation />
            </NotificationProvider>
          </SocketProvider>
        </ThemeProvider>
      </ReduxProvider>
    </ErrorBoundary>
  );
}
