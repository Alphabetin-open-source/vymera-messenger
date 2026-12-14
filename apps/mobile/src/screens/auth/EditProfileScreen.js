import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Image,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/Ionicons';
import { updateProfileAsync, updateProfilePictureAsync } from '../../redux/slices/userSlice';
import { updateUser } from '../../redux/slices/authSlice';
import { uploadMedia } from '../../services/mediaService';
import { checkUsername } from '../../services/userService';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { toAbsoluteUrl } from '../../utils/media';

const EditProfileScreen = ({ navigation }) => {
  const { user } = useSelector((state) => state.auth);
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [countryCode, setCountryCode] = useState(user?.countryCode || '+91');
  const [mobileNumber, setMobileNumber] = useState(user?.mobileNumber || '');
  const [profilePicture, setProfilePicture] = useState(user?.profilePicture || null);
  const [usernameState, setUsernameState] = useState(null); // null | 'checking' | 'available' | 'taken'

  const dispatch = useDispatch();
  const { isLoading } = useSelector((state) => state.user);

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const usernameTimer = useRef(null);

  // Live username availability check (debounced) — the app shows a
  // green tick/red cross while typing, like Instagram's handle picker.
  useEffect(() => {
    const name = username.trim();
    if (!name || name === user?.username) {
      setUsernameState(null);
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(name)) {
      setUsernameState('taken');
      return;
    }
    setUsernameState('checking');
    clearTimeout(usernameTimer.current);
    usernameTimer.current = setTimeout(async () => {
      try {
        const res = await checkUsername(name);
        setUsernameState(res?.available ? 'available' : 'taken');
      } catch (e) {
        setUsernameState(null);
      }
    }, 400);
    return () => clearTimeout(usernameTimer.current);
  }, [username]);

  const handlePickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Photo access is required.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (result.canceled) return;

    const asset = result.assets[0];
    // Show the picked photo instantly…
    setProfilePicture(asset.uri);
    setUploadingPhoto(true);
    try {
      // …then upload it so the server URL persists (previously the
      // local file:// path was saved, which broke on restart).
      const uploaded = await uploadMedia({
        uri: asset.uri,
        type: asset.mimeType || 'image/jpeg',
        name: asset.fileName || `avatar-${Date.now()}.jpg`,
      });
      const url = uploaded.url || uploaded.mediaUrl;
      if (url) setProfilePicture(url);
    } catch (e) {
      console.error('Photo upload failed:', e);
      Alert.alert('Error', 'Photo upload failed. It will only show on this device.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSave = async () => {
    if (!fullName || !username) {
      Alert.alert('Error', 'Please fill in all required fields');
      return;
    }
    if (usernameState === 'taken') {
      Alert.alert('Error', 'That username is not available. Pick another one.');
      return;
    }
    const digits = mobileNumber.replace(/\D/g, '');
    if (!digits || digits.length < 5) {
      Alert.alert('Error', 'Enter a valid mobile number');
      return;
    }

    // Instant (optimistic) update: reflect the new profile across the
    // app immediately, then reconcile with the server response.
    const optimistic = {
      ...user,
      fullName: fullName.trim(),
      username: username.trim(),
      bio,
      countryCode,
      mobileNumber: digits,
      profilePicture,
    };
    const previous = user;
    dispatch(updateUser(optimistic));
    AsyncStorage.setItem('@user_data', JSON.stringify(optimistic)).catch(() => {});
    navigation.goBack();

    try {
      const result = await dispatch(updateProfileAsync({
        fullName: optimistic.fullName,
        username: optimistic.username,
        bio,
        countryCode,
        mobileNumber: digits,
        profilePicture,
      }));

      if (result.type === 'user/updateProfile/fulfilled') {
        dispatch(updateUser(result.payload));
        AsyncStorage.setItem('@user_data', JSON.stringify(result.payload)).catch(() => {});
      } else if (result.type === 'user/updateProfile/rejected') {
        // Roll back the optimistic update and surface the real error.
        dispatch(updateUser(previous));
        AsyncStorage.setItem('@user_data', JSON.stringify(previous)).catch(() => {});
        Alert.alert('Error', result.payload || 'Failed to update profile');
      }
    } catch (error) {
      dispatch(updateUser(previous));
      AsyncStorage.setItem('@user_data', JSON.stringify(previous)).catch(() => {});
      Alert.alert('Error', 'An error occurred: ' + error.message);
    }
  };

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.content}>
        <TouchableOpacity style={styles.imagePicker} onPress={handlePickImage}>
          {profilePicture ? (
            <Image source={{ uri: toAbsoluteUrl(profilePicture) }} style={styles.profileImage} />
          ) : (
            <View style={styles.placeholder}>
              <Text style={styles.placeholderText}>Change Photo</Text>
            </View>
          )}
        </TouchableOpacity>

        <Text style={styles.label}>Full Name *</Text>
        <TextInput
          style={styles.input}
          value={fullName}
          onChangeText={setFullName}
          placeholder="Enter your full name"
          autoCapitalize="words"
        />

        <Text style={styles.label}>Username *</Text>
        <View style={styles.usernameRow}>
          <Text style={styles.atSign}>@</Text>
          <TextInput
            style={[styles.input, styles.usernameInput]}
            value={username}
            onChangeText={(t) => setUsername(t.replace(/\s/g, '').toLowerCase())}
            placeholder="Choose a unique username"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {usernameState === 'checking' && (
            <Icon name="ellipsis-horizontal" size={20} color="#999" style={styles.usernameIcon} />
          )}
          {usernameState === 'available' && (
            <Icon name="checkmark-circle" size={20} color="#34C759" style={styles.usernameIcon} />
          )}
          {usernameState === 'taken' && (
            <Icon name="close-circle" size={20} color="#FF3B30" style={styles.usernameIcon} />
          )}
        </View>
        {usernameState === 'available' && (
          <Text style={styles.availableText}>Username is available</Text>
        )}
        {usernameState === 'taken' && username !== user?.username && (
          <Text style={styles.takenText}>Username not available</Text>
        )}

        <Text style={styles.label}>Mobile Number *</Text>
        <View style={styles.phoneRow}>
          <TextInput
            style={[styles.input, styles.codeInput]}
            value={countryCode}
            onChangeText={setCountryCode}
            placeholder="+91"
            keyboardType="phone-pad"
            maxLength={5}
          />
          <TextInput
            style={[styles.input, styles.phoneInput]}
            value={mobileNumber}
            onChangeText={setMobileNumber}
            placeholder="Mobile number"
            keyboardType="phone-pad"
            maxLength={15}
          />
        </View>

        <Text style={styles.label}>Bio</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={bio}
          onChangeText={setBio}
          placeholder="Write something about yourself"
          multiline
          numberOfLines={3}
        />

        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleSave}
          disabled={isLoading}
        >
          <Text style={styles.buttonText}>
            {isLoading ? 'Saving...' : 'Save Changes'}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    padding: 24,
    paddingTop: 40,
  },
  imagePicker: {
    alignSelf: 'center',
    marginBottom: 32,
  },
  profileImage: {
    width: 120,
    height: 120,
    borderRadius: 60,
  },
  placeholder: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#ddd',
    borderStyle: 'dashed',
  },
  placeholderText: {
    color: '#999',
    fontSize: 14,
    textAlign: 'center',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  input: {
    height: 50,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    paddingHorizontal: 12,
    marginBottom: 20,
    fontSize: 16,
  },
  usernameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  atSign: {
    fontSize: 18,
    color: '#666',
    marginRight: 6,
    marginBottom: 20,
    fontWeight: '600',
  },
  usernameInput: {
    flex: 1,
  },
  usernameIcon: {
    marginLeft: 8,
    marginBottom: 20,
  },
  availableText: {
    color: '#34C759',
    fontSize: 12,
    marginTop: -14,
    marginBottom: 16,
  },
  takenText: {
    color: '#FF3B30',
    fontSize: 12,
    marginTop: -14,
    marginBottom: 16,
  },
  phoneRow: {
    flexDirection: 'row',
  },
  codeInput: {
    width: 80,
    marginRight: 10,
    textAlign: 'center',
  },
  phoneInput: {
    flex: 1,
  },
  textArea: {
    height: 100,
    textAlignVertical: 'top',
    paddingTop: 12,
  },
  button: {
    backgroundColor: '#00A66B',
    height: 50,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: {
    backgroundColor: '#ccc',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});

export default EditProfileScreen;
