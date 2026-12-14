import React, { useEffect, useState } from 'react';
import { TouchableOpacity, Text, StyleSheet, View } from 'react-native';
import { useNavigation, useNavigationState } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/Ionicons';
import { getCallSession, subscribeCallSession, clearCallSession } from '../utils/callSession';
import { wasCallEnded, getActiveCall } from '../utils/activeCall';

// WhatsApp-style green bar shown at the top while a call is running
// in the background. Tapping it returns to the call screen.
const OngoingCallBar = () => {
  const navigation = useNavigation();
  const [session, setSession] = useState(getCallSession());
  const topRoute = useNavigationState((state) => {
    let s = state;
    while (s && s.routes && typeof s.index === 'number') {
      const r = s.routes[s.index];
      if (!r.state) return r.name;
      s = r.state;
    }
    return null;
  });

  useEffect(() => subscribeCallSession(setSession), []);

  // Stale session after hang-up — drop the green bar immediately.
  useEffect(() => {
    if (!session?.callId) return;
    if (wasCallEnded(session.callId)) {
      clearCallSession();
      setSession(null);
    }
  }, [session?.callId, topRoute]);

  if (!session) return null;
  if (wasCallEnded(session.callId)) return null;
  // Ringing inbound with no pickup yet — never show green return bar.
  if (!getActiveCall() && !session.pickedUp && !session.isCaller) return null;
  if (topRoute === 'Call' || topRoute === 'IncomingCall' || topRoute === 'GroupCall') return null;

  return (
    <TouchableOpacity
      style={styles.bar}
      onPress={() =>
        navigation.navigate('Call', {
          callId: session.callId,
          peerId: session.peerId,
          peerName: session.peerName,
          peerAvatar: session.peerAvatar,
          callType: session.callType,
          isCaller: session.isCaller,
        })
      }
    >
      <View style={styles.inner}>
        <Icon name="call" size={16} color="#fff" />
        <Text style={styles.text} numberOfLines={1}>
          Return to call{session.peerName ? ` — ${session.peerName}` : ''}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  bar: {
    backgroundColor: '#1EBE5D',
    paddingTop: 30,
    paddingBottom: 10,
    paddingHorizontal: 16,
  },
  inner: { flexDirection: 'row', alignItems: 'center' },
  text: { color: '#fff', fontSize: 14, fontWeight: '600', marginLeft: 8, flex: 1 },
});

export default OngoingCallBar;
