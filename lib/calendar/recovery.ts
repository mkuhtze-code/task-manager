/**
 * One truthful reading of a calendar connection's sync state.
 *
 * Used by Preferences to say what is true now, instead of assuming the last
 * action worked: never synced, synced, behind, or failed with a retry.
 */

export const CALENDAR_STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export type CalendarSyncState = 'never_synced' | 'synced' | 'stale' | 'failed';

export interface CalendarSyncSummary {
  state: CalendarSyncState;
  label: string;
  detail: string | null;
  canRetry: boolean;
}

export interface CalendarSyncFacts {
  syncStatus: string | null;
  syncError: string | null;
  lastSyncAt: string | null;
}

function ago(lastSyncAt: string | null, nowMs: number): string {
  if (!lastSyncAt) return 'never';
  const lastMs = Date.parse(lastSyncAt);
  if (!Number.isFinite(lastMs)) return 'at an unknown time';
  const diffMs = Math.max(0, nowMs - lastMs);
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'less than a minute ago';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}

export function describeCalendarSync(
  facts: CalendarSyncFacts,
  now = Date.now()
): CalendarSyncSummary {
  if (facts.syncStatus === 'error') {
    return {
      state: 'failed',
      label: 'Last sync failed',
      detail: facts.syncError || 'The cause is not known. Try again.',
      canRetry: true,
    };
  }
  if (!facts.lastSyncAt) {
    return {
      state: 'never_synced',
      label: 'Not synced yet',
      detail: 'The first sync has not finished.',
      canRetry: true,
    };
  }
  const lastMs = Date.parse(facts.lastSyncAt);
  if (!Number.isFinite(lastMs)) {
    return {
      state: 'stale',
      label: 'Sync is behind',
      detail: 'The last sync time is not readable. Try again.',
      canRetry: true,
    };
  }
  if (now - lastMs > CALENDAR_STALE_AFTER_MS) {
    return {
      state: 'stale',
      label: 'Sync is behind',
      detail: `Last synced ${ago(facts.lastSyncAt, now)}.`,
      canRetry: true,
    };
  }
  return {
    state: 'synced',
    label: 'Synced',
    detail: `Last synced ${ago(facts.lastSyncAt, now)}.`,
    canRetry: false,
  };
}
