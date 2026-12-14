// Hermes often formats toLocaleTimeString in UTC. Shift with the phone's
// own timezone offset so last seen and message times match the device clock.

const asInstant = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  let text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(text)) text = `${text.replace(' ', 'T')}Z`;
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(text)) text = `${text}Z`;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
};

const wallClock = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000);

const sameDay = (a, b) => a.getUTCFullYear() === b.getUTCFullYear()
  && a.getUTCMonth() === b.getUTCMonth()
  && a.getUTCDate() === b.getUTCDate();

export const formatTimeIST = (dateStr) => {
  const instant = asInstant(dateStr);
  if (!instant) return '';
  const wall = wallClock(instant);
  let hour = wall.getUTCHours();
  const minute = String(wall.getUTCMinutes()).padStart(2, '0');
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return `${hour}:${minute} ${suffix}`;
};

export const formatDateIST = (dateStr) => {
  const instant = asInstant(dateStr);
  if (!instant) return '';
  const wall = wallClock(instant);
  const day = String(wall.getUTCDate()).padStart(2, '0');
  const month = String(wall.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${wall.getUTCFullYear()}`;
};

export const formatLastSeen = (dateStr) => {
  const instant = asInstant(dateStr);
  if (!instant) return '';
  const wall = wallClock(instant);
  const today = wallClock(new Date());
  const time = formatTimeIST(dateStr);
  if (sameDay(wall, today)) return `last seen today at ${time}`;
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  if (sameDay(wall, yesterday)) return `last seen yesterday at ${time}`;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `last seen ${wall.getUTCDate()} ${months[wall.getUTCMonth()]} at ${time}`;
};
