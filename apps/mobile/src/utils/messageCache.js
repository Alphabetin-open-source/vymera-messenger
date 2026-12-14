import AsyncStorage from '@react-native-async-storage/async-storage';

const slimMessage = (m) => ({
  _id: m._id,
  chatId: m.chatId,
  content: m.content,
  messageType: m.messageType,
  mediaUrl: m.mediaUrl,
  mediaMetadata: m.mediaMetadata,
  duration: m.duration,
  sender: m.sender,
  senderId: m.senderId,
  status: m.status,
  createdAt: m.createdAt,
  replyTo: m.replyTo,
  replyToContent: m.replyToContent,
  replySenderName: m.replySenderName,
  forwardedFrom: m.forwardedFrom,
});

/** Keep a decrypted message on disk before anything can wipe the server copy. */
export async function rememberMessages(chatId, messages) {
  if (!chatId || !messages?.length) return;
  const key = `@cache_msgs_${chatId}`;
  let list = [];
  try {
    const raw = await AsyncStorage.getItem(key);
    list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) list = [];
  } catch (e) {
    list = [];
  }
  const seen = new Set(list.map((m) => m && m._id).filter(Boolean));
  messages.forEach((m) => {
    if (!m?._id || m.locked || seen.has(m._id)) return;
    seen.add(m._id);
    list.push(slimMessage(m));
  });
  const slim = list.slice(-80);
  await AsyncStorage.setItem(key, JSON.stringify(slim));
  const latest = slim[slim.length - 1];
  if (!latest) return;
  try {
    const rawChats = await AsyncStorage.getItem('@cache_chats');
    const chats = rawChats ? JSON.parse(rawChats) : [];
    const rows = Array.isArray(chats) ? chats : [];
    const idx = rows.findIndex((c) => (c._id || c.id) === chatId);
    if (idx >= 0) {
      rows[idx] = {
        ...rows[idx],
        lastMessage: latest,
        lastMessageAt: latest.createdAt || rows[idx].lastMessageAt,
        pendingDelivery: false,
      };
    }
    await AsyncStorage.setItem('@cache_chats', JSON.stringify(rows.slice(0, 80)));
  } catch (e) {}
}
