import React, { useEffect } from 'react';
import { AppState, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useDispatch, useSelector } from 'react-redux';
import { logoutAsync } from '../redux/slices/authSlice';
import { assertSimMatches } from '../utils/simNumber';
import { runScheduledBackup } from '../utils/backupSchedule';
import { ensureKeys } from '../utils/e2ee';
import { updateProfile } from '../services/userService';
import { updateUser } from '../redux/slices/authSlice';
import { useTheme } from '../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import Constants from 'expo-constants';

// Splash Screen
import SplashScreen from '../screens/SplashScreen';

// Auth Screens
import LoginScreen from '../screens/auth/LoginScreen';
import OTPScreen from '../screens/auth/OTPScreen';
import RegisterScreen from '../screens/auth/RegisterScreen';
import PermissionsScreen from '../screens/auth/PermissionsScreen';
import EditProfileScreen from '../screens/auth/EditProfileScreen';

// Main Screens
import ChatsScreen from '../screens/chats/ChatsScreen';
import ChatScreen from '../screens/chats/ChatScreen';
import MediaViewerScreen from '../screens/chats/MediaViewerScreen';
import SearchUsersScreen from '../screens/chats/SearchUsersScreen';
import StarredMessagesScreen from '../screens/chats/StarredMessagesScreen';
import CallsScreen from '../screens/calls/CallsScreen';
import StatusScreen from '../screens/status/StatusScreen';
import StatusViewerScreen from '../screens/status/StatusViewerScreen';
import ChannelScreen from '../screens/channels/ChannelScreen';
import CallScreen from '../screens/calls/CallScreen';
import IncomingCallScreen from '../screens/calls/IncomingCallScreen';
import GroupCallScreen from '../screens/calls/GroupCallScreen';
import GroupsScreen from '../screens/groups/GroupsScreen';
import GroupScreen from '../screens/groups/GroupScreen';
import CreateGroupScreen from '../screens/groups/CreateGroupScreen';
import GroupSettingsScreen from '../screens/groups/GroupSettingsScreen';
import GroupMembersScreen from '../screens/groups/GroupMembersScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import ContactProfileScreen from '../screens/profile/ContactProfileScreen';
import MyQRCodeScreen from '../screens/profile/MyQRCodeScreen';
import InviteFriendsScreen from '../screens/profile/InviteFriendsScreen';
import SettingsScreen from '../screens/settings/SettingsScreen';
import PrivacySettingsScreen from '../screens/settings/PrivacySettingsScreen';
import BlockedUsersScreen from '../screens/settings/BlockedUsersScreen';
import SecuritySettingsScreen from '../screens/settings/SecuritySettingsScreen';
import NotificationSettingsScreen from '../screens/settings/NotificationSettingsScreen';
import BackupScreen from '../screens/settings/BackupScreen';
import VaultScreen from '../screens/settings/VaultScreen';
import BroadcastScreen from '../screens/chats/BroadcastScreen';
import DigitalCardScreen from '../screens/profile/DigitalCardScreen';
import LinkDeviceScreen from '../screens/settings/LinkDeviceScreen';
import { flushDueScheduledMessages } from '../utils/scheduledMessages';
import { sendMessageAsync } from '../redux/slices/chatSlice';
import { store } from '../redux/store';
import HelpScreen from '../screens/settings/HelpScreen';
import SupportScreen from '../screens/settings/SupportScreen';
import AboutScreen from '../screens/settings/AboutScreen';
import LegalScreen from '../screens/settings/LegalScreen';
import CallListener from '../components/CallListener';
import MessageSoundListener from '../components/MessageSoundListener';
import OfflineBanner from '../components/OfflineBanner';
import OngoingCallBar from '../components/OngoingCallBar';
import deviceService from '../services/deviceService';
import { registerDevice } from '../services/userService';

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();

const MainTabs = () => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: colors.header },
        headerTintColor: colors.headerText,
        tabBarStyle: {
          backgroundColor: colors.tab,
          height: 56 + insets.bottom,
          paddingBottom: insets.bottom,
          paddingTop: 4,
          borderTopColor: colors.border,
        },
        tabBarIcon: ({ focused, color, size }) => {
          let iconName;

          if (route.name === 'Chats') {
            iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
          } else if (route.name === 'Updates') {
            iconName = focused ? 'ellipse' : 'ellipse-outline';
          } else if (route.name === 'Calls') {
            iconName = focused ? 'call' : 'call-outline';
          } else if (route.name === 'Groups') {
            iconName = focused ? 'people' : 'people-outline';
          } else if (route.name === 'Profile') {
            iconName = focused ? 'person' : 'person-outline';
          }

          return <Icon name={iconName} size={size} color={color} />;
        },
        tabBarActiveTintColor: '#00A66B',
        tabBarInactiveTintColor: colors.sub,
      })}
    >
      <Tab.Screen
        name="Chats"
        component={ChatsScreen}
        options={{ title: 'Vymera', tabBarLabel: 'Chats' }}
      />
      <Tab.Screen
        name="Updates"
        component={StatusScreen}
        options={{ title: 'Vymera', tabBarLabel: 'Updates' }}
      />
      <Tab.Screen
        name="Calls"
        component={CallsScreen}
        options={{ title: 'Vymera', tabBarLabel: 'Calls' }}
      />
      <Tab.Screen
        name="Groups"
        component={GroupsScreen}
        options={{ title: 'Vymera', tabBarLabel: 'Groups' }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ title: 'Vymera', tabBarLabel: 'Profile' }}
      />
    </Tab.Navigator>
  );
};

const AuthStack = () => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="OTP" component={OTPScreen} />
      <Stack.Screen name="Permissions" component={PermissionsScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
    </Stack.Navigator>
  );
};

const MainStack = () => {
  const { colors } = useTheme();
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.header,
        },
        headerTintColor: colors.headerText,
        headerTitleStyle: {
          fontWeight: 'bold',
        },
      }}
    >
      <Stack.Screen 
        name="MainTabs" 
        component={MainTabs} 
        options={{ headerShown: false }}
      />
      <Stack.Screen name="Chat" component={ChatScreen} />
      <Stack.Screen name="StatusViewer" component={StatusViewerScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Channel" component={ChannelScreen} options={{ headerShown: false }} />
      <Stack.Screen name="MediaViewer" component={MediaViewerScreen} options={{ headerShown: false }} />
      <Stack.Screen name="SearchUsers" component={SearchUsersScreen} options={{ title: 'Search Users' }} />
      <Stack.Screen name="StarredMessages" component={StarredMessagesScreen} options={{ title: 'Starred messages' }} />
      <Stack.Screen name="Broadcast" component={BroadcastScreen} options={{ title: 'Broadcast' }} />
      <Stack.Screen name="DigitalCard" component={DigitalCardScreen} options={{ title: 'Digital Card' }} />
      <Stack.Screen name="Call" component={CallScreen} options={{ headerShown: false }} />
      <Stack.Screen name="IncomingCall" component={IncomingCallScreen} options={{ headerShown: false }} />
      <Stack.Screen name="GroupCall" component={GroupCallScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Group" component={GroupScreen} />
      <Stack.Screen name="CreateGroup" component={CreateGroupScreen} options={{ title: 'Create Group' }} />
      <Stack.Screen name="GroupSettings" component={GroupSettingsScreen} options={{ title: 'Group Settings' }} />
      <Stack.Screen name="GroupMembers" component={GroupMembersScreen} options={{ title: 'Group Members' }} />
      <Stack.Screen name="ContactProfile" component={ContactProfileScreen} options={{ title: 'Contact Info' }} />
      <Stack.Screen name="MyQRCode" component={MyQRCodeScreen} options={{ headerShown: false }} />
      <Stack.Screen name="InviteFriends" component={InviteFriendsScreen} options={{ title: 'Invite Friends' }} />
      <Stack.Screen name="EditProfile" component={EditProfileScreen} options={{ title: 'Edit Profile' }} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="PrivacySettings" component={PrivacySettingsScreen} options={{ title: 'Privacy' }} />
      <Stack.Screen name="BlockedUsers" component={BlockedUsersScreen} options={{ title: 'Blocked users' }} />
      <Stack.Screen name="SecuritySettings" component={SecuritySettingsScreen} options={{ title: 'Security' }} />
      <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} options={{ title: 'Notifications' }} />
      <Stack.Screen name="Backup" component={BackupScreen} options={{ title: 'Chat Backup' }} />
      <Stack.Screen name="Vault" component={VaultScreen} options={{ title: 'Vault' }} />
      {/* Legacy aliases — Wallet / DocumentVault renamed to Vault */}
      <Stack.Screen name="Wallet" component={VaultScreen} options={{ title: 'Vault' }} />
      <Stack.Screen name="DocumentVault" component={VaultScreen} options={{ title: 'Vault' }} />
      <Stack.Screen name="LinkDevice" component={LinkDeviceScreen} options={{ title: 'Linked Devices', headerShown: true }} />
      <Stack.Screen name="Help" component={HelpScreen} options={{ title: 'Help' }} />
      <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
      <Stack.Screen name="About" component={AboutScreen} options={{ title: 'About' }} />
      <Stack.Screen name="Legal" component={LegalScreen} options={{ title: 'Legal' }} />
    </Stack.Navigator>
  );
};

const AppNavigator = () => {
  const dispatch = useDispatch();
  const { isAuthenticated, user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (!isAuthenticated || !user?.mobileNumber) return undefined;
    let cancelled = false;
    const check = async () => {
      const sim = await assertSimMatches(user.countryCode, user.mobileNumber, { allowUnreadable: true });
      if (!cancelled && !sim.ok) dispatch(logoutAsync());
    };
    const flushScheduled = () => {
      flushDueScheduledMessages(async (item) => {
        const result = await store.dispatch(sendMessageAsync({
          chatId: item.chatId,
          content: item.content,
          messageType: item.messageType || 'text',
          recipientId: item.recipientId,
          recipientKey: item.recipientKey,
        }));
        if (sendMessageAsync.rejected.match(result)) {
          throw new Error(result.payload || 'send failed');
        }
      }).catch(() => {});
    };
    check();
    runScheduledBackup();
    flushScheduled();
    const schedulePoll = setInterval(flushScheduled, 30000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        check();
        runScheduledBackup();
        flushScheduled();
        ensureKeys()
          .then(async (keys) => {
            await updateProfile({ e2eePublicKey: keys.publicKey });
            dispatch(updateUser({ e2eePublicKey: keys.publicKey }));
          })
          .catch(() => {});
      }
    });
    return () => {
      cancelled = true;
      clearInterval(schedulePoll);
      sub.remove();
    };
  }, [isAuthenticated, user?.countryCode, user?.mobileNumber, dispatch]);

  // Register this device once signed in — used for the trusted-devices
  // list under Settings → Security.
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const keys = await ensureKeys();
        if (cancelled) return;
        await updateProfile({ e2eePublicKey: keys.publicKey });
        dispatch(updateUser({ e2eePublicKey: keys.publicKey }));
      } catch (e) {
        console.warn('Encryption key publish failed:', e.message);
      }
    })();
    return () => { cancelled = true; };
  }, [isAuthenticated, dispatch]);

  useEffect(() => {
    if (!isAuthenticated) return;
    (async () => {
      try {
        const { obtainAndRegisterPushToken, getCachedPushToken } = require('../utils/pushToken');
        const info = await deviceService.getDeviceInfo();
        const cached = await getCachedPushToken();
        await registerDevice({
          deviceId: info.deviceId,
          deviceName: info.deviceName || info.model,
          platform: info.platform,
          deviceModel: info.model,
          osVersion: info.osVersion,
          appVersion: Constants.expoConfig?.version || '1.0.0',
          ...(cached ? { pushToken: cached } : {}),
        });
        // Always refresh Expo/FCM tokens after login — locked-phone push
        // needs a non-empty devices.pushToken on the server.
        await obtainAndRegisterPushToken();
        const asked = await AsyncStorage.getItem('@vymera_delivery_ready');
        if (asked !== '1' && Platform.OS === 'android') {
          if (Platform.Version >= 33) {
            await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
          }
          try { NativeModules.VymeraWake?.requestBatteryExemption?.(); } catch (e) {}
          await AsyncStorage.setItem('@vymera_delivery_ready', '1');
        }
      } catch (e) {
        console.warn('Device registration failed:', e.message);
      }
    })();
  }, [isAuthenticated]);

  return (
    <>
      <OngoingCallBar />
      <OfflineBanner />
      <CallListener />
      <MessageSoundListener />
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
        }}
      >
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="Auth" component={AuthStack} />
        <Stack.Screen name="Main" component={MainStack} />
      </Stack.Navigator>
    </>
  );
};

export default AppNavigator;
