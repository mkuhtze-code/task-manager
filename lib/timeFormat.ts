import type { Task } from '@/lib/taskTypes';

// Local (not UTC) YYYY-MM-DD, so "Friday" means the user's Friday, not
// whatever day it happens to be in UTC at the time.
export function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export type ParsedClockTime = { hour: number; minute: number; label: string };

/** 12-hour clock hour plus meridiem to 0–23 hour. 12am = 0, 12pm = 12. */
export function to24Hour(hour: number, meridiem: 'am' | 'pm'): number {
  if (meridiem === 'am') return hour === 12 ? 0 : hour;
  return hour === 12 ? 12 : hour + 12;
}

/** Parse "2pm", "2 pm", "2:30pm", "14:00", "12am", "12pm", "noon", "midnight". */
export function parseClockText(raw: string): ParsedClockTime | null {
  const value = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!value) return null;
  if (value === 'noon') return { hour: 12, minute: 0, label: '12:00' };
  if (value === 'midnight') return { hour: 0, minute: 0, label: '00:00' };
  const m = value.replace(/\./g, '').match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  const hasColon = m[2] !== undefined;
  const meridiem = m[3] as 'am' | 'pm' | undefined;
  if (!meridiem && !hasColon) return null;
  let hour = parseInt(m[1], 10);
  const minute = m[2] !== undefined ? parseInt(m[2], 10) : 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = to24Hour(hour, meridiem);
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  return {
    hour,
    minute,
    label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

export function parseMins(raw: string): number | null {
  const str = raw.trim().toLowerCase();
  if (str.length === 0) return 0;
  const last = str.charAt(str.length - 1);
  let unit = 'm';
  let numStr = str;
  if (last === 'h' || last === 'm') {
    unit = last;
    numStr = str.slice(0, -1);
  }
  const num = parseFloat(numStr);
  if (isNaN(num)) return null;
  return unit === 'h' ? Math.round(num * 60) : Math.round(num);
}

export function fmtMins(mins: number): string {
  mins = Math.round(mins);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

// Turns a raw minute count back into something parseMins() can read, for
// filling in the capture time field when a suggestion chip is tapped.
export function minsToInput(mins: number): string {
  if (mins <= 0) return '0m';
  if (mins % 60 === 0) return `${mins / 60}h`;
  return `${mins}m`;
}

/** One short hour format for timeline labels and hour ranges, e.g. `6 AM – 12 PM`. */
export function fmtShortClock(timeStr: string): string {
  const [hStr, mStr] = timeStr.split(':');
  const hour24 = parseInt(hStr, 10);
  const minute = parseInt(mStr || '0', 10);
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return minute === 0 ? `${hour} ${suffix}` : `${hour}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function fmtShortHourRange(startMins: number, endMins: number): string {
  const toLabel = (mins: number) => fmtShortClock(
    `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
  );
  return `${toLabel(startMins)} – ${toLabel(endMins % 1440)}`;
}

export function fmtClock(timeStr: string): string {
  const [hStr, mStr] = timeStr.split(':');
  let h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  const ampm = h >= 12 ? 'p' : 'a';
  h = h % 12;
  if (h === 0) h = 12;
  return m === 0 ? `${h}${ampm}` : `${h}:${String(m).padStart(2, '0')}${ampm}`;
}

export function timeStringToMinutes(t: string): number {
  const parts = t.split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  return h * 60 + m;
}

export function fmtSurfaceDate(dateStr: string): string {
  // Parse as local, not UTC, to avoid off-by-one day display issues.
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function isScheduledForLater(t: Task, todayStr: string): boolean {
  if (!t.surface_date) return false;

  // Supabase's canonical schema stores surface_date as a PostgreSQL `date`,
  // but older/partially migrated data can arrive as a date-time string.
  // Comparing a date-time directly with YYYY-MM-DD makes a task scheduled
  // for today look "later" because `2026-08-24T... > 2026-08-24`.
  // Normalize to the date portion before comparing so today's tasks remain
  // visible regardless of the persisted representation.
  const surfaceDate = String(t.surface_date).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(surfaceDate)) return false;
  return surfaceDate > todayStr;
}
