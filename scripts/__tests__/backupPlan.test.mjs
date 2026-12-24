import { describe, expect, it } from 'vitest';
import {
  authCompanionName,
  dailySetAuthName,
  dailySetName,
  dateStamp,
  isCustomDump,
  newestDailySetName,
  parseDumpName,
  planRetention,
  REQUIRED_KEY_TABLES,
} from '../lib/backupPlan.mjs';

function datedNames(count, startDay = 1, kind = 'app') {
  const names = [];
  for (let i = 0; i < count; i += 1) {
    const date = new Date(Date.UTC(2026, 10, startDay + i)).toISOString().slice(0, 10);
    names.push(`archive-dokkit-docket-${date}${kind === 'auth' ? '-auth-users' : ''}.dump`);
  }
  return names;
}

describe('database backup naming and retention', () => {
  it('uses a UTC date in the daily-set file names', () => {
    expect(dateStamp(new Date('2026-12-24T23:59:59Z'))).toBe('2026-12-24');
    expect(dailySetName('2026-12-24')).toBe('daily-set-dokkit-docket-2026-12-24.dump');
    expect(dailySetAuthName('2026-12-24')).toBe('daily-set-dokkit-docket-2026-12-24-auth-users.dump');
    expect(parseDumpName('daily-set-dokkit-docket-2026-12-24-auth-users.dump')).toMatchObject({
      prefix: 'daily-set',
      date: '2026-12-24',
      kind: 'auth',
    });
    expect(parseDumpName('daily-set-dokkit-docket-2026-12-24.dump')).toMatchObject({
      prefix: 'daily-set',
      date: '2026-12-24',
      kind: 'app',
    });
    expect(parseDumpName('status-latest-backup.json')).toBeNull();
  });

  it('finds the auth-users companion for an app dump', () => {
    expect(authCompanionName('daily-set-dokkit-docket-2026-12-24.dump')).toBe(
      'daily-set-dokkit-docket-2026-12-24-auth-users.dump',
    );
    expect(authCompanionName('archive-dokkit-docket-2026-11-01-auth-users.dump')).toBe(
      'archive-dokkit-docket-2026-11-01-auth-users.dump',
    );
  });

  it('keeps 30 dates and marks the newest 7 as the daily set', () => {
    const names = [...datedNames(35), ...datedNames(35, 1, 'auth')];
    const plan = planRetention(names);

    expect(plan.keptDates).toBe(30);
    expect(plan.kept).toHaveLength(60);
    expect(plan.kept.slice(0, 14).every((copy) => copy.tier === 'daily-set')).toBe(true);
    expect(plan.kept.slice(14).every((copy) => copy.tier === 'archive')).toBe(true);
    expect(plan.deletes).toHaveLength(10);
    expect(plan.deletes).toEqual(expect.arrayContaining(datedNames(5, 1)));
    expect(plan.deletes).toEqual(expect.arrayContaining(datedNames(5, 1, 'auth')));
    expect(plan.kept[0].name).toBe('daily-set-dokkit-docket-2026-12-05.dump');
    expect(plan.kept[1].name).toBe('daily-set-dokkit-docket-2026-12-05-auth-users.dump');
  });

  it('moves older daily-set copies to archive and prunes beyond 30 dates', () => {
    const names = [
      'daily-set-dokkit-docket-2026-12-24.dump',
      'daily-set-dokkit-docket-2026-12-24-auth-users.dump',
      'daily-set-dokkit-docket-2026-12-23.dump',
      'daily-set-dokkit-docket-2026-12-23-auth-users.dump',
      'daily-set-dokkit-docket-2026-12-22.dump',
      'daily-set-dokkit-docket-2026-12-22-auth-users.dump',
      'daily-set-dokkit-docket-2026-12-21.dump',
      'daily-set-dokkit-docket-2026-12-21-auth-users.dump',
      'daily-set-dokkit-docket-2026-12-20.dump',
      'daily-set-dokkit-docket-2026-12-20-auth-users.dump',
      'daily-set-dokkit-docket-2026-12-19.dump',
      'daily-set-dokkit-docket-2026-12-19-auth-users.dump',
      'daily-set-dokkit-docket-2026-12-18.dump',
      'daily-set-dokkit-docket-2026-12-18-auth-users.dump',
      'daily-set-dokkit-docket-2026-12-17.dump',
      'daily-set-dokkit-docket-2026-12-17-auth-users.dump',
      ...datedNames(25, 1),
      ...datedNames(25, 1, 'auth'),
    ];
    const plan = planRetention(names);
    expect(plan.keptDates).toBe(30);
    expect(plan.moves).toEqual(
      expect.arrayContaining([
        {
          date: '2026-12-17',
          kind: 'app',
          from: 'daily-set-dokkit-docket-2026-12-17.dump',
          to: 'archive-dokkit-docket-2026-12-17.dump',
        },
        {
          date: '2026-12-17',
          kind: 'auth',
          from: 'daily-set-dokkit-docket-2026-12-17-auth-users.dump',
          to: 'archive-dokkit-docket-2026-12-17-auth-users.dump',
        },
      ]),
    );
    expect(plan.deletes).toHaveLength(6);
  });

  it('chooses the newest daily-set app dump for the restore check', () => {
    expect(
      newestDailySetName([
        'archive-dokkit-docket-2026-12-30.dump',
        'daily-set-dokkit-docket-2026-12-23.dump',
        'daily-set-dokkit-docket-2026-12-24-auth-users.dump',
        'daily-set-dokkit-docket-2026-12-24.dump',
        'status-latest-backup.json',
      ]),
    ).toBe('daily-set-dokkit-docket-2026-12-24.dump');
    expect(newestDailySetName(['archive-dokkit-docket-2026-12-30.dump'])).toBeNull();
  });

  it('rejects empty or non-pg_dump files', () => {
    expect(isCustomDump(Buffer.from('PGDMP\x01'))).toBe(true);
    expect(isCustomDump(Buffer.alloc(0))).toBe(false);
    expect(isCustomDump(Buffer.from('not a dump'))).toBe(false);
  });

  it('maps the owner key table names to real Dokkit tables', () => {
    expect(REQUIRED_KEY_TABLES.map((key) => [key.label, key.table])).toEqual([
      ['tasks', 'tasks'],
      ['meetings', 'meetings'],
      ['projects', 'jobs'],
      ['profiles', 'user_settings'],
      ['integration_proposals', 'integration_proposals'],
    ]);
  });
});
