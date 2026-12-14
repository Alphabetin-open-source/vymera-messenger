import { matchContacts } from '../services/userService';
import { ensureContactsPermission, loadDeviceContacts } from './deviceContacts';

// Phone-book people who already have a Vymera account.
export async function loadVymeraContacts() {
  const ok = await ensureContactsPermission();
  if (!ok) return [];
  const book = await loadDeviceContacts();
  const byDigits = {};
  book.forEach((c) => {
    if (c?.digits) byDigits[c.digits] = c;
  });
  const result = await matchContacts(Object.keys(byDigits));
  return (result.users || [])
    .map((u) => ({
      ...u,
      contactName: byDigits[u.matchedDigits]?.name || u.fullName,
      phoneLabel: byDigits[u.matchedDigits]?.number || u.mobileNumber || '',
    }))
    .sort((a, b) => (a.contactName || '').localeCompare(b.contactName || ''));
}
