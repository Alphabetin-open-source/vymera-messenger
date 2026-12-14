import React, { useEffect, useState } from 'react';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDispatch, useSelector } from 'react-redux';
import { createGroupAsync } from '../../redux/slices/groupSlice';
import { searchUsers } from '../../services/userService';
import { loadVymeraContacts } from '../../utils/vymeraContacts';
import * as ImagePicker from 'expo-image-picker';
import Icon from 'react-native-vector-icons/Ionicons';

const CreateGroupScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupPicture, setGroupPicture] = useState(null);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberHits, setMemberHits] = useState([]);
  const [members, setMembers] = useState([]);
  const [phoneContacts, setPhoneContacts] = useState([]);

  useEffect(() => {
    loadVymeraContacts().then(setPhoneContacts).catch(() => setPhoneContacts([]));
  }, []);
  
  const dispatch = useDispatch();
  const { isLoading } = useSelector((state) => state.group);

  const handlePickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });

    if (!result.canceled) {
      setGroupPicture(result.assets[0].uri);
    }
  };

  const handleCreate = async () => {
    if (!name) {
      Alert.alert('Error', 'Please enter group name');
      return;
    }

    const result = await dispatch(createGroupAsync({
      name,
      description,
      groupPicture,
      memberIds: members.map((m) => m._id),
    }));
    
    if (result.type === 'group/createGroup/fulfilled') {
      Alert.alert('Success', 'Group created successfully');
      navigation.goBack();
    } else if (result.type === 'group/createGroup/rejected') {
      Alert.alert('Error', result.payload);
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: 100 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <TouchableOpacity style={styles.imagePicker} onPress={handlePickImage}>
          {groupPicture ? (
            <Image source={{ uri: groupPicture }} style={styles.groupImage} />
          ) : (
            <View style={styles.placeholder}>
              <Icon name="camera" size={32} color="#999" />
              <Text style={styles.placeholderText}>Add Group Photo</Text>
            </View>
          )}
        </TouchableOpacity>

        <Text style={styles.label}>Group Name *</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Enter group name"
          autoCapitalize="words"
        />

        <Text style={styles.label}>Description</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={description}
          onChangeText={setDescription}
          placeholder="Write something about this group"
          multiline
          numberOfLines={3}
        />

        <Text style={styles.label}>Add from your contacts</Text>
        <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled>
          {phoneContacts.length === 0 ? (
            <Text style={{ color: '#888', marginBottom: 8 }}>No phone contacts on Vymera yet.</Text>
          ) : phoneContacts.map((u) => {
            const on = members.some((m) => m._id === u._id);
            return (
              <TouchableOpacity
                key={u._id}
                onPress={() => {
                  setMembers((list) => (
                    on ? list.filter((m) => m._id !== u._id) : [...list, u]
                  ));
                }}
                style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}
              >
                <Icon name={on ? 'checkbox' : 'square-outline'} size={22} color="#00A66B" />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text>{u.contactName || u.fullName}</Text>
                  <Text style={{ color: '#667781', fontSize: 12 }}>{u.phoneLabel}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <Text style={styles.label}>Or search Vymera</Text>
        <TextInput
          style={styles.input}
          value={memberQuery}
          onChangeText={async (text) => {
            setMemberQuery(text);
            if (text.trim().length < 2) {
              setMemberHits([]);
              return;
            }
            try {
              const res = await searchUsers(text.trim());
              setMemberHits(res.users || []);
            } catch (e) {
              setMemberHits([]);
            }
          }}
          placeholder="Search by Vymera ID or mobile"
          autoCapitalize="none"
        />
        {memberHits.map((u) => (
          <TouchableOpacity
            key={u._id}
            onPress={() => {
              setMembers((list) => (list.some((m) => m._id === u._id) ? list : [...list, u]));
              setMemberHits([]);
              setMemberQuery('');
            }}
            style={{ paddingVertical: 8 }}
          >
            <Text>{u.fullName} · @{u.username || u.alphaId}</Text>
          </TouchableOpacity>
        ))}
        {members.map((m) => (
          <Text key={m._id} style={{ color: '#075E54', marginBottom: 4 }}>
            {m.fullName}
          </Text>
        ))}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleCreate}
          disabled={isLoading}
        >
          <Text style={styles.buttonText}>
            {isLoading ? 'Creating...' : 'Create Group'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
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
  groupImage: {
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
    fontSize: 12,
    marginTop: 8,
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
  textArea: {
    height: 100,
    textAlignVertical: 'top',
    paddingTop: 12,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e5e5e5',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  button: {
    backgroundColor: '#00A66B',
    height: 50,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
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

export default CreateGroupScreen;
