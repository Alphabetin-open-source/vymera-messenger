/** Build / parse chat contact cards (Vaarta / WhatsApp-style). */

export const buildContactPayload = (person = {}) => {
  const name = String(person.name || person.fullName || 'Contact').trim() || 'Contact';
  const number = String(person.number || person.phone || person.mobile || '').trim();
  const phones = Array.isArray(person.phones) && person.phones.length
    ? person.phones.map((p) => String(p).trim()).filter(Boolean)
    : (number ? [number] : []);
  const primary = phones[0] || number || '';
  const vcard = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${name.replace(/\n/g, ' ')}`,
    primary ? `TEL;TYPE=CELL:${primary}` : null,
    'END:VCARD',
  ].filter(Boolean).join('\n');
  return { name, number: primary, phones, vcard };
};

export const parseContactPayload = (content) => {
  if (!content) return { name: 'Contact', number: '', phones: [], vcard: '' };
  if (typeof content === 'object') {
    return buildContactPayload(content);
  }
  const raw = String(content).trim();
  // Already a vCard blob
  if (/BEGIN:VCARD/i.test(raw)) {
    const name = (raw.match(/FN:(.+)/i) || [])[1]?.trim() || 'Contact';
    const number = (raw.match(/TEL[^:]*:(.+)/i) || [])[1]?.trim() || '';
    return buildContactPayload({ name, number, vcard: raw });
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.name || parsed.number || parsed.vcard)) {
      return buildContactPayload(parsed);
    }
  } catch (e) {}
  // Legacy "Name · +91..." or "Name\n+91..."
  const lines = raw.split(/[\n·|]/).map((s) => s.trim()).filter(Boolean);
  if (lines.length >= 2 && /\d{6,}/.test(lines[1])) {
    return buildContactPayload({ name: lines[0], number: lines[1] });
  }
  if (/^\+?\d[\d\s-]{6,}$/.test(raw)) {
    return buildContactPayload({ name: 'Contact', number: raw });
  }
  return buildContactPayload({ name: raw || 'Contact' });
};

export const contactPreviewLine = (content) => {
  const card = parseContactPayload(content);
  return card.name ? `👤 ${card.name}` : '👤 Contact';
};
