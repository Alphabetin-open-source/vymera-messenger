import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@vymera_scheduled_msgs_v1';

export const listScheduledMessages = async () => {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
};

const saveAll = async (list) => {
  await AsyncStorage.setItem(KEY, JSON.stringify(list.slice(0, 100)));
};

export const addScheduledMessage = async ({
  chatId, content, messageType = 'text', sendAt, peerName, recipientId, recipientKey,
}) => {
  const when = Number(sendAt);
  if (!chatId || !content?.trim() || !when || when <= Date.now()) {
    throw new Error('Pick a future time and enter a message.');
  }
  const list = await listScheduledMessages();
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    chatId,
    content: content.trim(),
    messageType,
    sendAt: when,
    peerName: peerName || 'Chat',
    recipientId: recipientId || null,
    recipientKey: recipientKey || null,
    createdAt: Date.now(),
  };
  list.push(entry);
  list.sort((a, b) => a.sendAt - b.sendAt);
  await saveAll(list);
  return entry;
};

export const removeScheduledMessage = async (id) => {
  const list = await listScheduledMessages();
  await saveAll(list.filter((m) => m.id !== id));
};

/**
 * Send every due scheduled message. sendFn({ chatId, content, messageType })
 * should resolve when the network send finishes.
 */
export const flushDueScheduledMessages = async (sendFn) => {
  const list = await listScheduledMessages();
  if (!list.length) return 0;
  const now = Date.now();
  const due = list.filter((m) => m.sendAt <= now);
  const keep = list.filter((m) => m.sendAt > now);
  let sent = 0;
  for (const item of due) {
    try {
      await sendFn(item);
      sent += 1;
    } catch (e) {
      // Keep failed ones for a later retry (cap 24h overdue).
      if (now - item.sendAt < 24 * 60 * 60 * 1000) keep.push(item);
    }
  }
  await saveAll(keep);
  return sent;
};
