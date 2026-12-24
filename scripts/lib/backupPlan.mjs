// Pure helpers for the nightly database backup and restore check.

export const BACKUP_BUCKET = 'database-backups';
export const BACKUP_STATUS_KEY = 'status-latest-backup.json';
export const RESTORE_STATUS_KEY = 'status-latest-restore.json';
export const DAILY_SET_COUNT = 7;
export const RETENTION_COUNT = 30;

const DUMP_NAME = /^(?:(daily-set|archive)-)?dokkit-docket-(\d{4}-\d{2}-\d{2})(-auth-users)?\.dump$/;

// Dokkit has no public.projects or public.profiles tables. Projects live in
// public.jobs and profile/settings rows live in public.user_settings. Keep the
// owner-facing labels and check the real tables that hold that data.
export const REQUIRED_KEY_TABLES = [
  { label: 'tasks', table: 'tasks' },
  { label: 'meetings', table: 'meetings' },
  { label: 'projects', table: 'jobs', note: 'Dokkit stores projects in jobs' },
  { label: 'profiles', table: 'user_settings', note: 'Dokkit stores profile and settings rows in user_settings' },
  { label: 'integration_proposals', table: 'integration_proposals' },
];

export function dateStamp(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function dailySetName(date) {
  return `daily-set-dokkit-docket-${date}.dump`;
}

export function dailySetAuthName(date) {
  return `daily-set-dokkit-docket-${date}-auth-users.dump`;
}

export function parseDumpName(name) {
  const match = DUMP_NAME.exec(name);
  if (!match) return null;
  return {
    prefix: match[1] ?? null,
    date: match[2],
    kind: match[3] ? 'auth' : 'app',
    name,
  };
}

export function authCompanionName(name) {
  const parsed = parseDumpName(name);
  if (!parsed) return null;
  if (parsed.kind === 'auth') return name;
  return name.replace(/\.dump$/, '-auth-users.dump');
}

// Keep the newest 30 backup dates. Each date has an app dump and an auth-users
// companion dump. The newest 7 dates are moved under the daily-set prefix so
// the copy to grab is obvious. Older dates move to the archive prefix.
export function planRetention(names) {
  const byDate = new Map();
  for (const name of names) {
    const parsed = parseDumpName(name);
    if (!parsed) continue;
    if (!byDate.has(parsed.date)) byDate.set(parsed.date, {});
    const slot = byDate.get(parsed.date);
    const existing = slot[parsed.kind];
    if (!existing || (parsed.prefix === 'daily-set' && existing.prefix !== 'daily-set')) {
      slot[parsed.kind] = parsed;
    }
  }

  const sorted = [...byDate.entries()]
    .map(([date, files]) => ({ date, files }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const keep = sorted.slice(0, RETENTION_COUNT);
  const deletes = sorted
    .slice(RETENTION_COUNT)
    .flatMap((entry) => Object.values(entry.files).map((file) => file.name));
  const moves = [];
  const kept = [];
  keep.forEach((entry, index) => {
    const tier = index < DAILY_SET_COUNT ? 'daily-set' : 'archive';
    for (const file of Object.values(entry.files)) {
      const suffix = file.kind === 'auth' ? '-auth-users' : '';
      const target = `${tier}-dokkit-docket-${entry.date}${suffix}.dump`;
      if (file.name !== target) moves.push({ date: entry.date, kind: file.kind, from: file.name, to: target });
      kept.push({ date: entry.date, name: target, tier, kind: file.kind });
    }
  });

  return { kept, keptDates: keep.length, moves, deletes };
}

export function newestDailySetName(names) {
  const daily = names
    .map(parseDumpName)
    .filter((entry) => entry && entry.prefix === 'daily-set' && entry.kind === 'app')
    .sort((a, b) => b.date.localeCompare(a.date));
  return daily[0]?.name ?? null;
}

export function isCustomDump(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === 'PGDMP';
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
