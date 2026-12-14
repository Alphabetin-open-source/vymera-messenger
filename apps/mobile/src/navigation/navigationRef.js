import { createNavigationContainerRef, CommonActions } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

let pendingNav = null;
let flushTimer = null;

function scheduleFlush() {
  if (flushTimer) return;
  let tries = 0;
  flushTimer = setInterval(() => {
    tries += 1;
    if (flushPendingNavigation() || tries > 40) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
  }, 250);
}

/**
 * Open a chat / group / channel from push tap, native intent, or invite link.
 * Prefers type/groupId/channelId so group notifications never open Chat by mistake.
 */
export function openConversation(data = {}) {
  if (!data || typeof data !== 'object') return false;

  const type = String(data.type || '');
  let chatId = data.chatId || data.vymera_chat || null;
  let groupId = data.groupId || data.vymera_group || null;
  let channelId = data.channelId || data.vymera_channel || null;

  // Prefer explicit types from push payloads.
  if (type === 'channel-post' || type === 'channel') {
    channelId = channelId || chatId;
    chatId = null;
    groupId = null;
  } else if (type === 'group-message' || type === 'group') {
    groupId = groupId || chatId;
    chatId = null;
    channelId = null;
  }

  // If both chatId and groupId were set to the same id (legacy bug), treat as group.
  if (groupId && chatId && String(groupId) === String(chatId)) {
    chatId = null;
  }

  if (!chatId && !groupId && !channelId) return false;

  pendingNav = { chatId, groupId, channelId };
  if (!flushPendingNavigation()) scheduleFlush();
  return true;
}

/** @deprecated use openConversation */
export function openFromNotification(data) {
  return openConversation(data);
}

export function flushPendingNavigation() {
  if (!pendingNav) return true;
  if (!navigationRef.isReady()) return false;

  const { chatId, groupId, channelId } = pendingNav;
  try {
    if (channelId) {
      navigationRef.dispatch(
        CommonActions.navigate({
          name: 'Main',
          params: { screen: 'Channel', params: { channelId } },
        })
      );
      pendingNav = null;
      return true;
    }
    if (groupId) {
      navigationRef.dispatch(
        CommonActions.navigate({
          name: 'Main',
          params: { screen: 'Group', params: { groupId } },
        })
      );
      pendingNav = null;
      return true;
    }
    if (chatId) {
      navigationRef.dispatch(
        CommonActions.navigate({
          name: 'Main',
          params: { screen: 'Chat', params: { chatId, _id: chatId } },
        })
      );
      pendingNav = null;
      return true;
    }
  } catch (e) {
    return false;
  }
  return false;
}
