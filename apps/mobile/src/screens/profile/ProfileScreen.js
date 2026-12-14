import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  Alert,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { logoutAsync, updateUser } from '../../redux/slices/authSlice';
import { uploadMedia } from '../../services/mediaService';
import { updateProfilePicture, getProfile } from '../../services/userService';
import api from '../../services/api';
import * as ImagePicker from 'expo-image-picker';
import Icon from 'react-native-vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { assertSimMatches } from '../../utils/simNumber';
import { useTheme } from '../../context/ThemeContext';
import { toAbsoluteUrl } from '../../utils/media';

const ProfileScreen = ({ navigation }) => {
  const { colors, isDark, setDarkMode } = useTheme();
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  useEffect(() => {
    getProfile()
      .then((res) => {
        if (res?.user) dispatch(updateUser(res.user));
      })
      .catch(() => {});
  }, [dispatch]);

  const openScreen = (name) => {
    navigation.navigate(name);
  };

  const handleChangePhoto = async (useCamera) => {
    try {
      let result;
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission needed', 'Camera access is required.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: true, aspect: [1, 1], quality: 0.7,
        });
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission needed', 'Photo access is required.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true, aspect: [1, 1], quality: 0.7,
        });
      }
      if (result.canceled) return;

      const asset = result.assets[0];
      setUploadingPhoto(true);
      const uploaded = await uploadMedia({
        uri: asset.uri,
        type: asset.mimeType || 'image/jpeg',
        name: asset.fileName || `avatar-${Date.now()}.jpg`,
      });
      const url = uploaded.url || uploaded.mediaUrl;
      if (url) {
        await updateProfilePicture(url);
        dispatch(updateUser({ profilePicture: url }));
        // Persist so the photo survives an app restart.
        const stored = await AsyncStorage.getItem('@user_data');
        if (stored) {
          const u = JSON.parse(stored);
          u.profilePicture = url;
          AsyncStorage.setItem('@user_data', JSON.stringify(u)).catch(() => {});
        }
      }
    } catch (e) {
      console.error('Photo update failed:', e);
      Alert.alert('Error', 'Could not update your profile photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const removePhoto = async () => {
    try {
      setUploadingPhoto(true);
      await updateProfilePicture(null);
      dispatch(updateUser({ profilePicture: null }));
      const stored = await AsyncStorage.getItem('@user_data');
      if (stored) {
        const u = JSON.parse(stored);
        u.profilePicture = null;
        AsyncStorage.setItem('@user_data', JSON.stringify(u)).catch(() => {});
      }
    } catch (e) {
      Alert.alert('Error', 'Could not remove your profile photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const onAvatarPress = () => {
    const buttons = [
      ...(user?.profilePicture
        ? [{
          text: 'View photo',
          onPress: () => navigation.navigate('MediaViewer', {
            uri: toAbsoluteUrl(user.profilePicture),
            mediaType: 'image',
            title: 'Profile photo',
          }),
        }]
        : []),
      { text: 'Camera', onPress: () => handleChangePhoto(true) },
      { text: 'Gallery', onPress: () => handleChangePhoto(false) },
      ...(user?.profilePicture
        ? [{ text: 'Remove photo', style: 'destructive', onPress: removePhoto }]
        : []),
      { text: 'Cancel', style: 'cancel' },
    ];
    Alert.alert('Profile Photo', 'View or change your profile photo', buttons);
  };

  const handleLogout = async () => {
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
              await dispatch(logoutAsync());
            } catch (error) {
              console.error('Logout error:', error);
            }
            navigation.reset({
              index: 0,
              routes: [{ name: 'Auth' }],
            });
          },
        },
      ]
    );
  };

  // Play Store + GDPR require an in-app way to request account deletion.
  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete account',
      'This permanently deletes your Vymera account, chats and media. This cannot be undone. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete my account',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Are you absolutely sure?',
              'Your account will be scheduled for permanent deletion.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Yes, delete',
                  style: 'destructive',
                  onPress: async () => {
                    try {
                      const sim = await assertSimMatches(user?.countryCode, user?.mobileNumber, { allowHiddenNumber: true });
                      if (!sim.ok) {
                        Alert.alert('SIM required', sim.reason);
                        return;
                      }
                      await api.post('/users/account/delete');
                      await AsyncStorage.removeItem('@auth_token');
                      await AsyncStorage.removeItem('@user_data');
                      await dispatch(logoutAsync());
                      Alert.alert(
                        'Request submitted',
                        'Your account has been deleted on this phone. The number can be used to register again. Chats on this phone are removed.'
                      );
                      navigation.reset({ index: 0, routes: [{ name: 'Auth' }] });
                    } catch (e) {
                      Alert.alert('Error', 'Could not submit the deletion request. Try again later.');
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  const menuItems = [
    {
      icon: 'moon-outline',
      title: 'Dark mode',
      onPress: () => setDarkMode(!isDark),
      right: (
        <Switch
          value={isDark}
          onValueChange={setDarkMode}
          trackColor={{ false: '#767577', true: '#00A66B' }}
        />
      ),
    },
    {
      icon: 'person-outline',
      title: 'Edit Profile',
      onPress: () => openScreen('EditProfile'),
    },
    {
      icon: 'star-outline',
      title: 'Starred messages',
      onPress: () => openScreen('StarredMessages'),
    },
    {
      icon: 'qr-code-outline',
      title: 'My QR Code',
      onPress: () => openScreen('MyQRCode'),
    },
    {
      icon: 'share-social-outline',
      title: 'Invite Friends',
      onPress: () => openScreen('InviteFriends'),
    },
    {
      icon: 'desktop-outline',
      title: 'Linked Devices',
      onPress: () => openScreen('LinkDevice'),
    },
    {
      icon: 'lock-closed-outline',
      title: 'Privacy',
      onPress: () => openScreen('PrivacySettings'),
    },
    {
      icon: 'shield-outline',
      title: 'Security',
      onPress: () => openScreen('SecuritySettings'),
    },
    {
      icon: 'notifications-outline',
      title: 'Notifications',
      onPress: () => openScreen('NotificationSettings'),
    },
    {
      icon: 'chatbubbles-outline',
      title: 'Support',
      onPress: () => openScreen('Support'),
    },
    {
      icon: 'help-circle-outline',
      title: 'Help',
      onPress: () => openScreen('Help'),
    },
    {
      icon: 'document-text-outline',
      title: 'Legal & Policies',
      onPress: () => openScreen('Legal'),
    },
    {
      icon: 'cloud-upload-outline',
      title: 'Chat backup',
      onPress: () => openScreen('Backup'),
    },
    {
      icon: 'folder-open-outline',
      title: 'Vault',
      onPress: () => openScreen('Vault'),
    },
    {
      icon: 'megaphone-outline',
      title: 'Broadcast',
      onPress: () => openScreen('Broadcast'),
    },
    {
      icon: 'id-card-outline',
      title: 'Digital Card',
      onPress: () => openScreen('DigitalCard'),
    },
    {
      icon: 'information-circle-outline',
      title: 'About',
      onPress: () => openScreen('About'),
    },
    {
      icon: 'trash-outline',
      title: 'Delete Account',
      danger: true,
      onPress: handleDeleteAccount,
    },
  ];

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.header, { backgroundColor: colors.card }]}>
        <TouchableOpacity style={styles.avatarWrap} onPress={onAvatarPress} activeOpacity={0.85}>
          <View style={styles.avatar}>
            {user?.profilePicture ? (
              <Image source={{ uri: toAbsoluteUrl(user.profilePicture) }} style={styles.avatarImage} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>
                  {user?.fullName?.charAt(0) || 'U'}
                </Text>
              </View>
            )}
            {!!uploadingPhoto && (
              <View style={styles.avatarLoading}>
                <ActivityIndicator color="#fff" />
              </View>
            )}
          </View>
          <View style={styles.cameraBadge}>
            <Icon name="camera" size={16} color="#fff" />
          </View>
        </TouchableOpacity>
        <Text style={[styles.name, { color: colors.text }]}>{user?.fullName || 'User'}</Text>
        <Text style={styles.username}>@{user?.username || 'username'}</Text>
        <Text style={styles.phone}>{(user?.countryCode || '') + ' ' + (user?.mobileNumber || '')}</Text>
        {!!user?.alphaId && <Text style={styles.vymeraId}>ID {user.alphaId}</Text>}
        {!!user?.bio && <Text style={styles.bio}>{user.bio}</Text>}
      </View>

      <View style={styles.menuContainer}>
        {menuItems.map((item, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.menuItem, { backgroundColor: colors.card }]}
            onPress={item.onPress}
          >
            <Icon name={item.icon} size={24} color={item.danger ? '#FF3B30' : '#00A66B'} />
            <Text style={[styles.menuText, { color: item.danger ? '#FF3B30' : colors.text }]}>{item.title}</Text>
            {item.right || <Icon name="chevron-forward" size={20} color="#ccc" />}
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
        <Icon name="log-out-outline" size={24} color="#FF3B30" />
        <Text style={styles.logoutText}>Logout</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 28,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  avatarWrap: {
    marginBottom: 16,
  },
  avatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    overflow: 'hidden',
  },
  avatarLoading: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: '#fff',
    fontSize: 40,
    fontWeight: 'bold',
  },
  name: {
    fontSize: 22,
    fontWeight: '700',
    color: '#111',
    textAlign: 'center',
  },
  username: {
    fontSize: 15,
    color: '#00A66B',
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'center',
  },
  phone: {
    fontSize: 13,
    color: '#667781',
    marginTop: 4,
    textAlign: 'center',
  },
  vymeraId: {
    fontSize: 12,
    color: '#98a1a8',
    marginTop: 2,
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  bio: {
    fontSize: 14,
    color: '#3b4a54',
    lineHeight: 20,
    marginTop: 10,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
  menuContainer: {
    marginTop: 16,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  menuText: {
    flex: 1,
    fontSize: 16,
    marginLeft: 16,
    color: '#000',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    marginTop: 16,
    marginHorizontal: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FF3B30',
  },
  logoutText: {
    flex: 1,
    fontSize: 16,
    marginLeft: 16,
    color: '#FF3B30',
    fontWeight: '600',
  },
});

export default ProfileScreen;
