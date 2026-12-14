const msg = document.getElementById('msg');
const mobile = () => document.getElementById('mobile').value.replace(/\D/g, '');
document.getElementById('send').onclick = async () => {
  msg.textContent = 'Sending…';
  const res = await fetch('/api/auth/send-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ countryCode: document.getElementById('cc').value, mobileNumber: mobile() })
  });
  const data = await res.json().catch(() => ({}));
  msg.textContent = data.message || (res.ok ? 'Code sent.' : 'Could not send the code.');
};
document.getElementById('del').onclick = async () => {
  if (!confirm('Delete this Vymera account permanently?')) return;
  msg.textContent = 'Deleting…';
  const res = await fetch('/api/auth/delete-with-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobileNumber: mobile(), otp: document.getElementById('otp').value.trim() })
  });
  const data = await res.json().catch(() => ({}));
  msg.textContent = data.message || (res.ok ? 'Account deleted.' : 'Could not delete the account.');
};
