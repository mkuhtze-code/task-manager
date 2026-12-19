import { describe, expect, it } from 'vitest';
import {
  buildRepairPlan,
  checkDrift,
  evaluateDatabaseDrift,
  historyMd5,
  validateHistorySnapshot,
} from '../lib/migrationLedger.mjs';

const alpha = { version: '20260101000000', name: 'alpha' };
const beta = { version: '20260102000000', name: 'beta' };

describe('migration history drift guard', () => {
  it('passes when local files and live history match', () => {
    const result = checkDrift([alpha, beta], [alpha, beta]);

    expect(result.ok).toBe(true);
    expect(result.problems).toEqual([]);
    expect(result.localCount).toBe(2);
    expect(result.liveCount).toBe(2);
  });

  it('fails when a local version is missing from live history', () => {
    const result = checkDrift([alpha, beta], [alpha]);

    expect(result.ok).toBe(false);
    expect(result.problems).toContainEqual(expect.objectContaining({
      code: 'MISSING_LIVE',
      version: beta.version,
      name: beta.name,
    }));
    expect(result.problems[0].message).toContain('is not recorded in live history');
  });

  it('fails when a live version has no local migration file', () => {
    const result = checkDrift([alpha], [alpha, beta]);

    expect(result.ok).toBe(false);
    expect(result.problems).toContainEqual(expect.objectContaining({
      code: 'MISSING_LOCAL',
      version: beta.version,
      name: beta.name,
    }));
    expect(result.problems[0].message).toContain('has no local migration file');
  });

  it('fails when a migration name is duplicated in live history', () => {
    const local = [
      alpha,
      beta,
    ];
    const live = [
      alpha,
      { version: beta.version, name: alpha.name },
    ];

    const result = checkDrift(local, live);

    expect(result.ok).toBe(false);
    expect(result.problems).toContainEqual(expect.objectContaining({
      code: 'DUPLICATE_NAME',
      name: 'alpha',
    }));
    expect(result.problems.some((problem) => problem.message.includes('is duplicated by versions'))).toBe(true);
  });

  it('fails plainly when the database has no migration history table', async () => {
    const missingTableError = Object.assign(
      new Error('relation "supabase_migrations.schema_migrations" does not exist'),
      { code: '42P01' },
    );

    const result = await evaluateDatabaseDrift({
      local: [alpha],
      query: async () => {
        throw missingTableError;
      },
    });

    expect(result.ok).toBe(false);
    expect(result.problems).toEqual([
      expect.objectContaining({
        code: 'HISTORY_TABLE_MISSING',
        message: expect.stringContaining('supabase_migrations.schema_migrations is missing'),
      }),
    ]);
  });

  it('checks a history snapshot and hashes rows in version order', () => {
    const rows = [
      { version: '20260102000000', name: beta.name },
      { version: '20260101000000', name: alpha.name },
    ];

    expect(validateHistorySnapshot(rows)).toEqual([]);
    expect(validateHistorySnapshot([
      { version: 'bad', name: alpha.name },
      { version: '20260101000000', name: alpha.name },
      { version: '20260101000000', name: beta.name },
    ])).toEqual(expect.arrayContaining([
      expect.stringContaining('version must be 14 digits'),
      expect.stringContaining('appears more than once'),
    ]));
    expect(historyMd5(rows)).toBe(historyMd5([...rows].reverse()));
    expect(historyMd5(rows)).toBe('1c5664b48952c8ca1288f7d20b172d1f');
  });

  it('re-keys a wrong-version row and deletes a duplicate-name stray', () => {
    const local = [alpha, beta];
    const live = [
      { version: '20251231000000', name: alpha.name },
      alpha,
      { version: '20251231000001', name: beta.name },
    ];

    const plan = buildRepairPlan(local, live);

    expect(plan.ok).toBe(true);
    expect(plan.summary.matchedCount).toBe(1);
    expect(plan.summary.duplicateNameDeleteCount).toBe(1);
    expect(plan.summary.rekeyedCount).toBe(1);
    expect(plan.deletes).toHaveLength(2);
    expect(plan.inserts).toEqual([expect.objectContaining(beta)]);
    expect(plan.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });
});
