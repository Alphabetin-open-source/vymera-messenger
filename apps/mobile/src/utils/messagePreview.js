import { isEnvelope } from './e2ee';
import { contactPreviewLine } from './contactCard';

/** WhatsApp/Vaarta-style one-line preview for chat list + notification banners. */
export const previewTextOf = (m) => {
  if (!m) return 'No messages yet';
  if (m.locked || isEnvelope(m.content)) return 'New message';

  switch (m.messageType) {
    case 'image':
      return m.content ? `📷 ${m.content}` : '📷 Photo';
    case 'video':
      return m.content ? `🎬 ${m.content}` : '🎬 Video';
    case 'audio':
      return '🎤 Voice message';
    case 'document':
      return '📄 Document';
    case 'location':
      return '📍 Location';
    case 'contact':
      return contactPreviewLine(m.content);
    case 'poll': {
      try {
        const p = typeof m.content === 'string' ? JSON.parse(m.content) : m.content;
        return p?.question ? `📊 ${p.question}` : '📊 Poll';
      } catch (e) {
        return '📊 Poll';
      }
    }
    case 'view_once':
      return '👁 View once';
    case 'call': {
      try {
        const c = typeof m.content === 'string' ? JSON.parse(m.content || '{}') : (m.content || {});
        const what = c.callType === 'video' ? 'video' : 'voice';
        if (c.result === 'rejected') return `Declined ${what} call`;
        if (c.result === 'missed') return `Missed ${what} call`;
        if (c.result === 'ended') return what === 'video' ? 'Video call' : 'Voice call';
      } catch (e) {}
      return '📞 Call';
    }
    default:
      return (typeof m.content === 'string' && m.content.trim()) ? m.content : 'New message';
  }
};

export const hasChatPreview = (chat) => {
  if (!chat) return false;
  // WhatsApp-style: blank chats opened from + stay off the list until the
  // first real message (or pending inbound delivery).
  if (chat.pendingDelivery) return true;
  const m = chat.lastMessage;
  if (!m) return false;
  // Server getChats strips ciphertext from lastMessage — still a real row.
  if (m._id || m.id) return true;
  if (m.messageType && m.messageType !== 'text') return true;
  if (m.content || m.mediaUrl) return true;
  // createdAt alone is not enough — createChat used to stamp empty rows.
  return false;
};
