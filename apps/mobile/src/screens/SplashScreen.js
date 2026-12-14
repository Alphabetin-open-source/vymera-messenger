import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  StatusBar,
  Alert,
  PermissionsAndroid,
  NativeModules,
  Platform,
  BackHandler,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useDispatch, useSelector } from 'react-redux';
import { loadStoredAuth } from '../redux/slices/authSlice';

const SplashScreen = () => {
  const navigation = useNavigation();
  const dispatch = useDispatch();
  const { isAuthenticated, needsProfile } = useSelector((state) => state.auth);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.5)).current;
  const [ready, setReady] = React.useState(false);

  useEffect(() => {
    Animated.sequence([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 500,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 4,
        useNativeDriver: true,
      }),
    ]).start();

    const init = async () => {
      // Clear leftover call / BackgroundActions logo cards from older builds.
      // Keep AlertPoll armed — it is the locked-phone fallback.
      try { NativeModules.VymeraWake?.clearAllCallUi?.(); } catch (e) {}
      try { NativeModules.VymeraWake?.stopCallForeground?.(); } catch (e) {}
      try {
        const BA = require('react-native-background-actions').default;
        if (BA?.isRunning?.()) await BA.stop();
      } catch (e) {}
      await dispatch(loadStoredAuth());
      setTimeout(() => setReady(true), 1500);
    };
    init();
  }, [dispatch, fadeAnim, scaleAnim]);

  useEffect(() => {
    if (!ready) return;
    const state = navigation.getState();
    const top = state?.routes?.[state.index]?.name;
    if (top && top !== 'Splash') return;

    if (isAuthenticated) {
      if (needsProfile) {
        navigation.replace('Auth', { screen: 'Register' });
        return;
      }
      (async () => {
        let pending = null;
        try { pending = await NativeModules.VymeraWake?.getPendingCall?.(); } catch (e) {}
        if (pending?.callId && pending.action === 'answer') {
          navigation.replace('Main', {
            screen: 'IncomingCall',
            params: {
              callId: pending.callId,
              callerId: pending.callerId,
              callerName: pending.callerName,
              callType: pending.callType || 'audio',
              autoAnswer: true,
              answerNonce: Date.now(),
            },
          });
          return;
        }
        navigation.replace('Main');
        // Open any pending group/channel/chat from notif tap or invite link.
        setTimeout(() => {
          try {
            require('../navigation/navigationRef').flushPendingNavigation();
          } catch (e) {}
        }, 400);
      })();
    } else {
      navigation.replace('Auth');
    }
  }, [ready, isAuthenticated, needsProfile, navigation]);

  // A finished call can reveal this screen again. Do not stay on the logo.
  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      if (!ready || !isAuthenticated || needsProfile) return;
      const state = navigation.getState();
      const top = state?.routes?.[state.index]?.name;
      if (top === 'Splash') navigation.replace('Main');
    });
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isAuthenticated || needsProfile) return false;
      navigation.replace('Main');
      return true;
    });
    return () => {
      unsub();
      back.remove();
    };
  }, [navigation, ready, isAuthenticated, needsProfile]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#00A66B" />

      <Animated.View
        style={[
          styles.logoContainer,
          {
            opacity: fadeAnim,
            transform: [{ scale: scaleAnim }],
          },
        ]}
      >
        <View style={styles.logo}>
          <Text style={styles.logoText}>V</Text>
        </View>
      </Animated.View>

      <Animated.Text style={[styles.appName, { opacity: fadeAnim }]}>
        VYMERA
      </Animated.Text>

      <Animated.Text style={[styles.tagline, { opacity: fadeAnim }]}>
        Secure. Fast. Modern.
      </Animated.Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoContainer: {
    marginBottom: 24,
  },
  logo: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 16,
  },
  logoText: {
    fontSize: 48,
    fontWeight: 'bold',
    color: '#00A66B',
  },
  appName: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 8,
  },
  tagline: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
  },
});

export default SplashScreen;
