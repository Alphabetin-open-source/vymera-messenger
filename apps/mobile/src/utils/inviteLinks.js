import { Alert } from 'react-native';
import { joinGroupByInvite } from '../services/groupService';
import { joinChannelByUsername, getChannel } from '../services/channelService';
import { openConversation } from '../navigation/navigationRef';

/**
 * Parse Vymera group/channel invite URLs.
 * Examples:
 *   https://api.vymera.app/g/abc123
 *   https://api.vymera.app/c/official
 *   vymera://group-invite/abc123
 *   vymera://channel/official
 *   com.vymera.app://g/abc123
 */
export function parseInviteUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let href = raw.trim();
  if (/^www\./i.test(href)) href = `https://${href}`;
  else if (/^api\.vymera\.app\//i.test(href)) href = `https://${href}`;

  try {
    // Custom schemes
    const custom = href.match(
      /^(?:vymera|com\.vymera\.app):\/\/(?:group-invite|g)\/([^/?#]+)/i
    );
    if (custom) return { kind: 'group', code: decodeURIComponent(custom[1]) };

    const customCh = href.match(
      /^(?:vymera|com\.vymera\.app):\/\/(?:channel|c)\/([^/?#]+)/i
    );
    if (customCh) return { kind: 'channel', code: decodeURIComponent(customCh[1]) };

    const u = new URL(href.includes('://') ? href : `https://${href}`);
    const host = (u.hostname || '').toLowerCase();
    const isVymera = host === 'api.vymera.app'
      || host === 'vymera.app'
      || host === 'www.vymera.app'
      || host.endsWith('.vymera.app');
    if (!isVymera) return null;

    const parts = u.pathname.replace(/^\/+/, '').split('/');
    if (parts[0] === 'g' && parts[1]) {
      return { kind: 'group', code: decodeURIComponent(parts[1]) };
    }
    if (parts[0] === 'c' && parts[1]) {
      return { kind: 'channel', code: decodeURIComponent(parts[1]) };
    }
    // Web hash fallbacks: /web/#group-invite/CODE or #channel/HANDLE
    const hash = (u.hash || '').replace(/^#/, '');
    const hm = hash.match(/^(?:group-invite|g)\/([^/?#]+)/i);
    if (hm) return { kind: 'group', code: decodeURIComponent(hm[1]) };
    const hc = hash.match(/^(?:channel|c)\/([^/?#]+)/i);
    if (hc) return { kind: 'channel', code: decodeURIComponent(hc[1]) };
  } catch (e) {
    return null;
  }
  return null;
}

export function isVymeraInviteUrl(url) {
  return !!parseInviteUrl(url);
}

/**
 * Join (if needed) and open the group/channel inside the app.
 * Returns true when handled (caller should NOT open a browser).
 */
export async function openInviteUrl(url) {
  const parsed = parseInviteUrl(url);
  if (!parsed) return false;

  try {
    if (parsed.kind === 'group') {
      const res = await joinGroupByInvite(parsed.code);
      const group = res?.group;
      const groupId = group?._id || group?.id;
      if (!groupId) throw new Error(res?.message || 'Could not open group');
      openConversation({ type: 'group-message', groupId });
      return true;
    }

    if (parsed.kind === 'channel') {
      let channelId = parsed.code;
      try {
        await joinChannelByUsername(parsed.code);
      } catch (e) {
        // Already following / public browse still OK
      }
      try {
        const ch = await getChannel(parsed.code);
        channelId = ch?.channel?.id || ch?.channel?._id || parsed.code;
      } catch (e) {}
      openConversation({ type: 'channel-post', channelId });
      return true;
    }
  } catch (e) {
    Alert.alert(
      'Invite link',
      e?.response?.data?.message || e.message || 'Could not open this link in Vymera.'
    );
    return true; // still handled — don't bounce to browser
  }
  return false;
}
