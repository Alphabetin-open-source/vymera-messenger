import React, { useCallback } from 'react';
// useLayoutEffect via React namespace for header title
import { useFocusEffect } from '@react-navigation/native';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Image,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { getCallHistoryAsync, initiateCallAsync } from '../../redux/slices/callSlice';
import { useSocket } from '../../context/SocketContext';
import Icon from 'react-native-vector-icons/Ionicons';
import { formatDateIST } from '../../utils/format';
import { Alert } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { toAbsoluteUrl } from '../../utils/media';

const CallsScreen = ({ navigation }) => {
  const { colors } = useTheme();
  const dispatch = useDispatch();
  const { callHistory } = useSelector((state) => state.call);
  const { user } = useSelector((state) => state.auth);
  const socket = useSocket();

  useFocusEffect(
    useCallback(() => {
      dispatch(getCallHistoryAsync(1));
    }, [dispatch])
  );

  React.useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Vymera',
      headerTitleStyle: { fontWeight: '800', fontSize: 22, letterSpacing: 0.2 },
    });
  }, [navigation]);

  // Tap a call row or the call button to ring that person again.
  const redial = async (otherUser, callType) => {
    const peerId = otherUser?._id || otherUser?.id;
    if (!peerId) return;
    const result = await dispatch(initiateCallAsync({ userId: peerId, callType }));
    if (initiateCallAsync.fulfilled.match(result)) {
      const call = result.payload;
      socket?.initiateCall({ userId: peerId, callType, callId: call._id });
      navigation.navigate('Call', {
        callId: call._id,
        peerId,
        peerName: otherUser.fullName,
        peerAvatar: otherUser.profilePicture,
        callType,
        isCaller: true,
      });
    } else {
      Alert.alert('Error', result.payload || 'Could not start the call');
    }
  };

  const renderCallItem = ({ item }) => {
    const myId = user?._id || user?.id;
    const others = (item.participants || []).filter((p) => (p._id || p.id) !== myId);
    const otherUser = others[0];
    const title = others.map((p) => p.fullName).filter(Boolean).join(', ') || otherUser?.fullName || 'Unknown';
    const callStatus = String(item.status || '').toLowerCase();
    const duration = Number(item.duration) || 0;
    const isOutgoing = (item.caller?._id || item.caller?.id || item.callerId) === myId;
    const isVideo = item.callType === 'video' || item.type === 'video';
    const isDeclined = callStatus === 'rejected';
    const isMissed = !isDeclined && (
      callStatus === 'missed'
      || (!isOutgoing && (callStatus === 'initiated' || callStatus === 'ringing' || (callStatus === 'ended' && duration === 0)))
    );
    const kind = isVideo ? 'video' : 'audio';
    const label = isDeclined
      ? `Declined ${kind} call`
      : isMissed
        ? `Missed ${kind} call`
        : `${isOutgoing ? 'Outgoing' : 'Incoming'} ${kind} call`;
    const badOutcome = isMissed || isDeclined;

    return (
      <TouchableOpacity
        style={[styles.callItem, { backgroundColor: colors.bg }]}
        onPress={() => redial(otherUser, item.callType || 'audio')}
      >
        <View style={styles.avatar}>
          {otherUser?.profilePicture ? (
            <Image source={{ uri: toAbsoluteUrl(otherUser.profilePicture) }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarText}>
                {otherUser?.fullName?.charAt(0) || 'U'}
              </Text>
            </View>
          )}
        </View>
        
        <View style={styles.callInfo}>
          <Text style={[styles.username, { color: colors.text }]}>{title}</Text>
          <View style={styles.callDetails}>
            <Icon
              name={isDeclined ? 'call-outline' : isMissed ? 'call-missed' : isOutgoing ? 'call-outline' : 'call-received'}
              size={16}
              color={badOutcome ? '#FF3B30' : '#666'}
            />
            <Text style={[styles.callType, badOutcome && styles.missedCall]}>
              {label}
            </Text>
            <Text style={styles.time}>
              {formatDateIST(item.createdAt)}
            </Text>
          </View>
        </View>

        {/* WhatsApp-style: icon shows the call type, tap to redial */}
        <TouchableOpacity
          style={styles.callButton}
          onPress={() => redial(otherUser, item.callType || 'audio')}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Icon
            name={isVideo ? 'videocam' : 'call'}
            size={24}
            color="#00A66B"
          />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <FlatList
        data={callHistory}
        renderItem={renderCallItem}
        keyExtractor={(item) => item._id}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Icon name="call-outline" size={64} color="#ccc" />
            <Text style={styles.emptyText}>No calls yet</Text>
          </View>
        }
      />
      
      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('SearchUsers')}
      >
        <Icon name="add" size={24} color="#fff" />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  callItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ececec',
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    marginRight: 12,
    overflow: 'hidden',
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
    fontSize: 24,
    fontWeight: 'bold',
  },
  callInfo: {
    flex: 1,
  },
  username: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  callDetails: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  callType: {
    fontSize: 14,
    color: '#666',
    marginLeft: 4,
  },
  missedCall: {
    color: '#FF3B30',
  },
  time: {
    fontSize: 14,
    color: '#999',
    marginLeft: 8,
  },
  callButton: {
    padding: 12,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
  },
  emptyText: {
    fontSize: 18,
    color: '#999',
    marginTop: 16,
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#00A66B',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
});

export default CallsScreen;
