import { describe, expect, it } from 'vitest';
import {
  authCompanionBackupName,
  buildDriveReadme,
  DRIVE_BACKUP_README_NAME,
  driveDumpAppProperties,
  isDokkitCreatedDump,
  isDokkitCreatedReadme,
  newestDailySetBackupName,
  parseDriveDumpName,
  planDriveRetention,
  type DriveFileLike,
} from '../driveRotation';

function appFile(id: string, name: string, kind: 'app' | 'auth', date: string): DriveFileLike {
  return { id, name, appProperties: driveDumpAppProperties(date, kind) };
}

function dateAt(day: number) {
  return new Date(Date.UTC(2026, 10, day)).toISOString().slice(0, 10);
}

describe('Google Drive backup rotation', () => {
  it('keeps 30 dates and marks the newest 7 as daily-set', () => {
    const files: DriveFileLike[] = [];
    for (let day = 1; day <= 35; day += 1) {
      const date = dateAt(day);
      files.push(appFile(`app-${day}`, `archive-dokkit-docket-${date}.dump`, 'app', date));
      files.push(appFile(`auth-${day}`, `archive-dokkit-docket-${date}-auth-users.dump`, 'auth', date));
    }

    const plan = planDriveRetention(files);
    expect(plan.keptDates).toBe(30);
    expect(plan.kept).toHaveLength(60);
    expect(plan.kept.slice(0, 14).every((file) => file.tier === 'daily-set')).toBe(true);
    expect(plan.kept.slice(14).every((file) => file.tier === 'archive')).toBe(true);
    expect(plan.deletes).toHaveLength(10);
    expect(plan.deletes).toEqual(expect.arrayContaining([
      { id: 'app-1', name: `archive-dokkit-docket-${dateAt(1)}.dump` },
      { id: 'auth-5', name: `archive-dokkit-docket-${dateAt(5)}-auth-users.dump` },
    ]));
    expect(plan.moves).toContainEqual({
      id: 'app-35',
      from: `archive-dokkit-docket-${dateAt(35)}.dump`,
      to: `daily-set-dokkit-docket-${dateAt(35)}.dump`,
      date: dateAt(35),
      kind: 'app',
    });
  });

  it('does not delete or rename anything Dokkit did not create', () => {
    const oldDate = dateAt(1);
    const files: DriveFileLike[] = [
      // Looks exactly like a backup, but has no Dokkit marker.
      { id: 'user-file', name: `archive-dokkit-docket-${oldDate}.dump`, appProperties: null },
      { id: 'other', name: 'Holiday photos', appProperties: { somethingElse: 'true' } },
      appFile('app-new', `daily-set-dokkit-docket-${dateAt(30)}.dump`, 'app', dateAt(30)),
    ];

    const plan = planDriveRetention(files);
    expect(plan.deletes).toEqual([]);
    expect(plan.moves).toEqual([]);
    expect(plan.kept.map((file) => file.id)).toEqual(['app-new']);
  });

  it('only deletes Dokkit-created dumps beyond 30 dates, never a README or other file', () => {
    const files: DriveFileLike[] = [];
    for (let day = 1; day <= 31; day += 1) {
      const date = dateAt(day);
      files.push(appFile(`app-${day}`, `archive-dokkit-docket-${date}.dump`, 'app', date));
    }
    files.push({ id: 'readme', name: DRIVE_BACKUP_README_NAME, appProperties: { dokkitBackup: 'true', dokkitBackupKind: 'readme' } });
    files.push({ id: 'unmarked', name: `archive-dokkit-docket-${dateAt(1)}-auth-users.dump` });

    const plan = planDriveRetention(files);
    expect(plan.deletes).toEqual([{ id: 'app-1', name: `archive-dokkit-docket-${dateAt(1)}.dump` }]);
    expect(plan.deletes.some((file) => file.id === 'readme' || file.id === 'unmarked')).toBe(false);
  });

  it('moves older daily-set files to archive and fixes duplicate app copies for one date', () => {
    const files: DriveFileLike[] = [];
    for (let day = 2; day <= 10; day += 1) {
      const date = dateAt(day);
      files.push(appFile(`app-${day}`, `daily-set-dokkit-docket-${date}.dump`, 'app', date));
      files.push(appFile(`auth-${day}`, `daily-set-dokkit-docket-${date}-auth-users.dump`, 'auth', date));
    }
    files.push(
      appFile('app-2-dup', `archive-dokkit-docket-${dateAt(2)}.dump`, 'app', dateAt(2)),
      appFile('app-10-dup', `daily-set-dokkit-docket-${dateAt(10)}.dump`, 'app', dateAt(10)),
    );

    const plan = planDriveRetention(files);
    expect(plan.deletes).toEqual(expect.arrayContaining([
      { id: 'app-2-dup', name: `archive-dokkit-docket-${dateAt(2)}.dump` },
      { id: 'app-10', name: `daily-set-dokkit-docket-${dateAt(10)}.dump` },
    ]));
    expect(plan.moves).toEqual(expect.arrayContaining([
      { id: 'app-2', from: `daily-set-dokkit-docket-${dateAt(2)}.dump`, to: `archive-dokkit-docket-${dateAt(2)}.dump`, date: dateAt(2), kind: 'app' },
      { id: 'auth-2', from: `daily-set-dokkit-docket-${dateAt(2)}-auth-users.dump`, to: `archive-dokkit-docket-${dateAt(2)}-auth-users.dump`, date: dateAt(2), kind: 'auth' },
    ]));
  });

  it('marks files and finds the newest daily-set dump pair', () => {
    const date = '2026-12-24';
    const appName = `daily-set-dokkit-docket-${date}.dump`;
    expect(parseDriveDumpName(appName)).toMatchObject({ prefix: 'daily-set', date, kind: 'app' });
    expect(parseDriveDumpName(`daily-set-dokkit-docket-${date}-auth-users.dump`)).toMatchObject({ kind: 'auth' });
    expect(parseDriveDumpName('Holiday photos')).toBeNull();
    expect(isDokkitCreatedDump(appFile('a', appName, 'app', date))).toBe(true);
    expect(isDokkitCreatedDump({ id: 'u', name: appName })).toBe(false);
    expect(isDokkitCreatedReadme({ id: 'r', name: DRIVE_BACKUP_README_NAME, appProperties: { dokkitBackup: 'true', dokkitBackupKind: 'readme' } })).toBe(true);
    expect(authCompanionBackupName(appName)).toBe(`daily-set-dokkit-docket-${date}-auth-users.dump`);
    expect(newestDailySetBackupName([
      `archive-dokkit-docket-2026-12-30.dump`,
      `daily-set-dokkit-docket-${date}-auth-users.dump`,
      appName,
    ])).toBe(appName);
    expect(newestDailySetBackupName([`archive-dokkit-docket-${date}.dump`])).toBeNull();
  });

  it('writes a plain README with the date, restore steps and privacy warning', () => {
    const text = buildDriveReadme({ date: '2026-12-24', accountEmail: 'owner@example.com' });
    expect(text).toContain('Backup date: 2026-12-24 (UTC)');
    expect(text).toContain('owner@example.com');
    expect(text).toContain('pg_restore --no-owner --no-privileges --section=pre-data');
    expect(text).toContain('daily-set-dokkit-docket-2026-12-24-auth-users.dump');
    expect(text).toContain('docs/operations/BACKUP_AND_RESTORE.md');
    expect(text).toContain("contains all of the account's data");
    expect(text).toContain('Dokkit does not create sharing links');
  });
});
