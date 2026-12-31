/** Common IANA time zones offered by trip clock controls. */
export const COMMON_TIME_ZONES = [
  'Pacific/Auckland', 'Pacific/Chatham', 'Pacific/Fiji', 'Australia/Sydney', 'Australia/Melbourne',
  'Australia/Brisbane', 'Australia/Perth', 'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles',
  'America/Denver', 'America/Chicago', 'America/New_York', 'America/Toronto', 'America/Vancouver',
  'America/Mexico_City', 'America/Sao_Paulo', 'America/Argentina/Buenos_Aires',
  'Atlantic/Reykjavik', 'Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin',
  'Europe/Amsterdam', 'Europe/Madrid', 'Europe/Rome', 'Europe/Athens', 'Europe/Helsinki',
  'Europe/Istanbul', 'Europe/Moscow', 'Africa/Cairo', 'Africa/Johannesburg', 'Africa/Nairobi',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Hong_Kong',
  'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Jerusalem', 'Asia/Riyadh',
  'Pacific/Apia', 'Pacific/Tahiti', 'UTC',
] as const;

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function validTimeZone(value: string | null | undefined): string | null {
  const zone = value?.trim();
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

/** Selectable zones with the current/device zone first when it is not listed. */
export function timeZoneOptions(current?: string | null): string[] {
  const first = validTimeZone(current) || deviceTimeZone();
  return Array.from(new Set([first, ...COMMON_TIME_ZONES]));
}
