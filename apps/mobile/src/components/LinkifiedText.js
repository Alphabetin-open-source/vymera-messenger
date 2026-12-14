import React from 'react';
import { Text, Linking, StyleSheet } from 'react-native';
import { isVymeraInviteUrl, openInviteUrl } from '../utils/inviteLinks';

const URL_RE = /(https?:\/\/[^\s]+|www\.[^\s]+|vymera:\/\/[^\s]+|api\.vymera\.app\/[^\s]+)/gi;

/**
 * Renders message text with tappable blue links (invite URLs, http, etc.).
 * Vymera group/channel invites open in-app — never a webview.
 */
export default function LinkifiedText({ text, style, linkStyle }) {
  const raw = text == null ? '' : String(text);
  if (!raw) return null;
  const parts = [];
  let last = 0;
  let match;
  const re = new RegExp(URL_RE);
  while ((match = re.exec(raw)) !== null) {
    if (match.index > last) {
      parts.push({ t: 'text', v: raw.slice(last, match.index) });
    }
    parts.push({ t: 'link', v: match[0] });
    last = match.index + match[0].length;
  }
  if (last < raw.length) parts.push({ t: 'text', v: raw.slice(last) });
  if (!parts.length) parts.push({ t: 'text', v: raw });

  const open = async (url) => {
    let href = url;
    if (/^www\./i.test(href)) href = `https://${href}`;
    else if (/^api\.vymera\.app\//i.test(href)) href = `https://${href}`;
    if (isVymeraInviteUrl(href)) {
      await openInviteUrl(href);
      return;
    }
    Linking.openURL(href).catch(() => {});
  };

  return (
    <Text style={style}>
      {parts.map((p, i) => (
        p.t === 'link' ? (
          <Text
            key={`l-${i}`}
            style={[styles.link, linkStyle]}
            onPress={() => open(p.v)}
          >
            {p.v}
          </Text>
        ) : (
          <Text key={`t-${i}`}>{p.v}</Text>
        )
      ))}
    </Text>
  );
}

const styles = StyleSheet.create({
  link: {
    color: '#027EB5',
    textDecorationLine: 'underline',
  },
});
