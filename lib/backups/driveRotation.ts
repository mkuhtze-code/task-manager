// Pure rules for the Google Drive copy of database backups.
//
// Dokkit only uploads to the user's chosen (or default) folder and marks every
// file it creates with appProperties. Rotation only renames or deletes files
// with that marker, so other files in a picked folder are never touched.

export const DRIVE_BACKUP_FOLDER_NAME = 'Dokkit Backups';
export const DRIVE_BACKUP_README_NAME = 'Dokkit Backups README.txt';
export const DRIVE_BACKUP_MARKER = 'dokkitBackup';
export const DRIVE_BACKUP_KIND = 'dokkitBackupKind';
export const DRIVE_BACKUP_DATE = 'dokkitBackupDate';
export const DRIVE_BACKUP_KEEP_DATES = 30;
export const DRIVE_BACKUP_DAILY_SET_DATES = 7;

const DUMP_NAME = /^(?:(daily-set|archive)-)?dokkit-docket-(\d{4}-\d{2}-\d{2})(-auth-users)?\.dump$/;

export type DriveBackupKind = 'app' | 'auth';
export type DriveBackupPrefix = 'daily-set' | 'archive' | null;

export type DriveFileLike = {
  id: string;
  name: string;
  appProperties?: Record<string, string> | null;
};

export type ParsedDriveDump = {
  prefix: DriveBackupPrefix;
  date: string;
  kind: DriveBackupKind;
  name: string;
};

export type DriveRotationMove = {
  id: string;
  from: string;
  to: string;
  date: string;
  kind: DriveBackupKind;
};

export type DriveRotationDelete = {
  id: string;
  name: string;
};

export function parseDriveDumpName(name: string): ParsedDriveDump | null {
  const match = DUMP_NAME.exec(name);
  if (!match) return null;
  return {
    prefix: (match[1] as DriveBackupPrefix) ?? null,
    date: match[2],
    kind: match[3] ? 'auth' : 'app',
    name,
  };
}

export function driveDumpName(date: string, kind: DriveBackupKind): string {
  return `dokkit-docket-${date}${kind === 'auth' ? '-auth-users' : ''}.dump`;
}

export function driveDumpAppProperties(date: string, kind: DriveBackupKind): Record<string, string> {
  return {
    [DRIVE_BACKUP_MARKER]: 'true',
    [DRIVE_BACKUP_KIND]: kind,
    [DRIVE_BACKUP_DATE]: date,
  };
}

export function driveReadmeAppProperties(date: string): Record<string, string> {
  return {
    [DRIVE_BACKUP_MARKER]: 'true',
    [DRIVE_BACKUP_KIND]: 'readme',
    [DRIVE_BACKUP_DATE]: date,
  };
}

export function authCompanionBackupName(name: string): string | null {
  const parsed = parseDriveDumpName(name);
  if (!parsed) return null;
  if (parsed.kind === 'auth') return name;
  return name.replace(/\.dump$/, '-auth-users.dump');
}

export function newestDailySetBackupName(names: string[]): string | null {
  const daily = names
    .map(parseDriveDumpName)
    .filter((entry): entry is ParsedDriveDump => Boolean(entry && entry.prefix === 'daily-set' && entry.kind === 'app'))
    .sort((a, b) => b.date.localeCompare(a.date));
  return daily[0]?.name ?? null;
}

export function isDokkitCreatedDump(file: DriveFileLike): boolean {
  const marker = file.appProperties?.[DRIVE_BACKUP_MARKER];
  const kind = file.appProperties?.[DRIVE_BACKUP_KIND];
  return marker === 'true' && (kind === 'app' || kind === 'auth');
}

export function isDokkitCreatedReadme(file: DriveFileLike): boolean {
  return file.appProperties?.[DRIVE_BACKUP_MARKER] === 'true'
    && file.appProperties?.[DRIVE_BACKUP_KIND] === 'readme';
}

export function isDokkitCreatedFile(file: DriveFileLike): boolean {
  return file.appProperties?.[DRIVE_BACKUP_MARKER] === 'true';
}

// Keep the newest 30 backup dates. The newest 7 dates are named daily-set-*.
// Older dates are named archive-*. Files without the Dokkit marker are ignored
// even when their name looks like a dump.
export function planDriveRetention(files: DriveFileLike[]) {
  const byDate = new Map<string, Partial<Record<DriveBackupKind, ParsedDriveDump & { id: string }>>>();
  const deletes: DriveRotationDelete[] = [];

  for (const file of files) {
    if (!isDokkitCreatedDump(file)) continue;
    const parsed = parseDriveDumpName(file.name);
    if (!parsed) continue;
    const markerKind = file.appProperties?.[DRIVE_BACKUP_KIND];
    if (markerKind !== parsed.kind) continue;
    const entry = { ...parsed, id: file.id };
    if (!byDate.has(parsed.date)) byDate.set(parsed.date, {});
    const slot = byDate.get(parsed.date)!;
    const existing = slot[parsed.kind];
    if (!existing) {
      slot[parsed.kind] = entry;
      continue;
    }
    // A retry can leave two Dokkit-created copies for one date. Keep the
    // daily-set one when there is a choice and delete the extra app copy.
    if (existing.prefix === 'daily-set' && entry.prefix !== 'daily-set') {
      deletes.push({ id: entry.id, name: entry.name });
    } else {
      deletes.push({ id: existing.id, name: existing.name });
      slot[parsed.kind] = entry;
    }
  }

  const sorted = [...byDate.entries()]
    .map(([date, filesByKind]) => ({ date, filesByKind }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const keep = sorted.slice(0, DRIVE_BACKUP_KEEP_DATES);
  for (const old of sorted.slice(DRIVE_BACKUP_KEEP_DATES)) {
    for (const file of Object.values(old.filesByKind)) {
      if (file) deletes.push({ id: file.id, name: file.name });
    }
  }

  const moves: DriveRotationMove[] = [];
  const kept: Array<{ id: string; name: string; date: string; kind: DriveBackupKind; tier: 'daily-set' | 'archive' }> = [];
  keep.forEach((entry, index) => {
    const tier = index < DRIVE_BACKUP_DAILY_SET_DATES ? 'daily-set' : 'archive';
    for (const kind of ['app', 'auth'] as const) {
      const file = entry.filesByKind[kind];
      if (!file) continue;
      const target = `${tier}-${driveDumpName(entry.date, kind)}`;
      if (file.name !== target) moves.push({ id: file.id, from: file.name, to: target, date: entry.date, kind });
      kept.push({ id: file.id, name: target, date: entry.date, kind, tier });
    }
  });

  return { kept, keptDates: keep.length, moves, deletes };
}

export function buildDriveReadme(args: { date: string; accountEmail?: string | null }) {
  const date = args.date;
  const appDump = `daily-set-${driveDumpName(date, 'app')}`;
  const authDump = `daily-set-${driveDumpName(date, 'auth')}`;
  const lines = [
    'Dokkit database backup',
    '',
    `Backup date: ${date} (UTC)`,
    ...(args.accountEmail ? [`Google Drive account: ${args.accountEmail}`] : []),
    '',
    'What is in this folder:',
    `- ${appDump}: Dokkit app database (pg_dump custom format).`,
    `- ${authDump}: sign-in account rows (auth.users).`,
    '- archive-*: older copies. Dokkit keeps up to 30 backup dates; the newest 7 are daily-set.',
    '- This README is updated after each successful Google Drive backup.',
    '',
    'How to restore:',
    '1. Create a new Supabase project and copy its Postgres connection string.',
    '2. Download the two dump files for the date you want from this folder.',
    '3. Run these commands from a terminal with pg_restore installed:',
    `   pg_restore --no-owner --no-privileges --section=pre-data --dbname "$NEW_DB_URL" ${appDump}`,
    `   pg_restore --no-owner --no-privileges --dbname "$NEW_DB_URL" ${authDump}`,
    `   pg_restore --no-owner --no-privileges --section=data --dbname "$NEW_DB_URL" ${appDump}`,
    `   pg_restore --no-owner --no-privileges --section=post-data --dbname "$NEW_DB_URL" ${appDump}`,
    '4. Check the key tables have rows, then point Dokkit at the new project.',
    '5. The full runbook is docs/operations/BACKUP_AND_RESTORE.md in the Dokkit repository.',
    '',
    'Privacy:',
    "A backup file contains all of the account's data. It lives in the user's own Google Drive",
    'and is visible to whoever can see that Drive. Dokkit does not create sharing links.',
    'Keep this folder private.',
    '',
  ];
  return lines.join('\n');
}
