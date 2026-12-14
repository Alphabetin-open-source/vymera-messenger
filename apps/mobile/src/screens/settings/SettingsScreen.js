import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  Alert,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useDispatch, useSelector } from 'react-redux';
import { logoutAsync } from '../../redux/slices/authSlice';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../context/ThemeContext';
import Constants from 'expo-constants';

const SettingsScreen = ({ navigation }) => {
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  
  const { isDark, setDarkMode, colors } = useTheme();
  const [notificationsEnabled, setNotificationsEnabled] = React.useState(true);

  // Load notification settings from AsyncStorage on mount
  React.useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      const notifications = await AsyncStorage.getItem('@notifications_enabled');
      if (notifications !== null) {
        setNotificationsEnabled(JSON.parse(notifications));
      }
    } catch (error) {
      console.error('Error loading settings:', error);
    }
  };

  const handleNotificationToggle = async (value) => {
    setNotificationsEnabled(value);
    try {
      await AsyncStorage.setItem('@notifications_enabled', JSON.stringify(value));
      // Here you could also call an API to update server-side preferences
    } catch (error) {
      console.error('Error saving notification setting:', error);
    }
  };

  const handleDarkModeToggle = async (value) => {
    try {
      await setDarkMode(value);
    } catch (error) {
      console.error('Error saving dark mode setting:', error);
    }
  };

  const handleLogout = () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            try {
              console.log('Starting logout process...');
              
              // Dispatch logout action first
              const result = await dispatch(logoutAsync());
              console.log('Logout action result:', result);
              
              // Clear AsyncStorage regardless of API response
              await AsyncStorage.removeItem('@auth_token');
              await AsyncStorage.removeItem('@user_data');
              await AsyncStorage.removeItem('@notifications_enabled');
              await AsyncStorage.removeItem('@dark_mode_enabled');
              console.log('AsyncStorage cleared');
              
              // Navigate to login screen
              navigation.reset({
                index: 0,
                routes: [{ name: 'Login' }],
              });
              console.log('Navigation reset successful');
              
            } catch (error) {
              console.error('Logout error:', error);
              // Force logout even on error
              await AsyncStorage.removeItem('@auth_token');
              await AsyncStorage.removeItem('@user_data');
              navigation.reset({
                index: 0,
                routes: [{ name: 'Login' }],
              });
            }
          },
        },
      ]
    );
  };

  const settingsOptions = [
    {
      icon: 'person-outline',
      title: 'Account',
      description: 'Manage your account settings',
      onPress: () => navigation.navigate('EditProfile'),
    },
    {
      icon: 'cloud-outline',
      title: 'Chat Backup',
      description: 'Back up and restore your chats',
      onPress: () => navigation.navigate('Backup'),
    },
    {
      icon: 'notifications-outline',
      title: 'Notifications',
      description: 'Sounds, vibration and previews',
      onPress: () => navigation.navigate('NotificationSettings'),
    },
    {
      icon: 'desktop-outline',
      title: 'Linked Devices',
      description: 'Connect Vymera on your computer',
      onPress: () => navigation.navigate('LinkDevice'),
    },
    {
      icon: 'lock-closed-outline',
      title: 'Privacy',
      description: 'Last seen, profile photo, read receipts',
      onPress: () => navigation.navigate('PrivacySettings'),
    },
    {
      icon: 'shield-checkmark-outline',
      title: 'Security',
      description: 'Trusted devices and sign-in',
      onPress: () => navigation.navigate('SecuritySettings'),
    },
    {
      icon: 'folder-open-outline',
      title: 'Vault',
      description: 'Private encrypted files and photos',
      onPress: () => navigation.navigate('Vault'),
    },
    {
      icon: 'moon-outline',
      title: 'Dark Mode',
      description: 'Enable dark theme',
      rightElement: (
        <Switch
          value={isDark}
          onValueChange={handleDarkModeToggle}
          trackColor={{ false: '#767577', true: '#00A66B' }}
        />
      ),
    },
    {
      icon: 'help-circle-outline',
      title: 'Help & Support',
      description: 'FAQs and contacting support',
      onPress: () => navigation.navigate('Help'),
    },
    {
      icon: 'information-circle-outline',
      title: 'About',
      description: 'App information and version',
      onPress: () => navigation.navigate('About'),
    },
  ];

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>Settings</Text>
      </View>

      <View style={styles.content}>
        {settingsOptions.map((option, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.settingItem, { backgroundColor: colors.card }]}
            onPress={option.onPress}
            disabled={!option.onPress}
          >
            <View style={styles.settingIcon}>
              <Icon name={option.icon} size={24} color="#00A66B" />
            </View>
            <View style={[styles.settingInfo, { borderBottomColor: colors.border }]}>
              <Text style={[styles.settingTitle, { color: colors.text }]}>{option.title}</Text>
              <Text style={[styles.settingDescription, { color: colors.sub }]}>{option.description}</Text>
            </View>
            {option.rightElement || <Icon name="chevron-forward" size={20} color="#ccc" />}
          </TouchableOpacity>
        ))}

        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Icon name="log-out-outline" size={24} color="#FF3B30" />
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.footer}>
        <Text style={styles.version}>Vymera v{Constants.expoConfig?.version || '1.0.0'}</Text>
        <Text style={styles.poweredBy}>India's First Open-Source Messenger</Text>
        <Text style={styles.poweredBy}>Powered by Alphabetin Consulting & IT Services Pvt Ltd</Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    backgroundColor: '#fff',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#000',
  },
  content: {
    padding: 16,
  },
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  settingIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f0f8ff',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  settingInfo: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#000',
    marginBottom: 2,
  },
  settingDescription: {
    fontSize: 14,
    color: '#666',
  },
  footer: {
    padding: 16,
    alignItems: 'center',
  },
  version: {
    fontSize: 14,
    color: '#999',
  },
  poweredBy: {
    fontSize: 12,
    color: '#bbb',
    marginTop: 4,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginTop: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  logoutText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FF3B30',
    marginLeft: 8,
  },
});

export default SettingsScreen;
