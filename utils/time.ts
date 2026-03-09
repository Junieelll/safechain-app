import { getCalendars } from 'expo-localization';

export function getManilaTimestamp(): string {
  const timezone = getCalendars()[0]?.timeZone ?? 'Asia/Manila';

  const now = new Date();

  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00';

  const timestamp = `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}+08:00`;

  // ── Temporary debug — remove after confirming ──────────────────────────
  fetch('https://safechain.site/api/mobilee/debug.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      timestamp,
      device_timezone: timezone,
      js_iso:          new Date().toISOString(),
    }),
  }).catch(() => {}); // fire and forget

  return timestamp;
}