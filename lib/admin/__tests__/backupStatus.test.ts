import { describe, expect, it } from 'vitest';
import { readBackupHealth } from '../backupStatus';

function fakeAdmin(files: Record<string, unknown>) {
  return {
    storage: {
      from: () => ({
        download: async (key: string) => {
          if (!(key in files)) return { data: null, error: { message: 'not found' } };
          const value = files[key];
          return {
            data: { text: async () => (typeof value === 'string' ? value : JSON.stringify(value)) },
            error: null,
          };
        },
      }),
    },
  };
}

describe('admin backup status', () => {
  it('reads the last backup and restore status from the private bucket', async () => {
    const health = await readBackupHealth(
      fakeAdmin({
        'status-latest-backup.json': {
          date: '2026-12-24',
          backedUpAt: '2026-12-24T02:15:04.000Z',
          bucket: 'database-backups',
          objectName: 'daily-set-dokkit-docket-2026-12-24.dump',
          sizeBytes: 2048,
          sha256: 'abc',
        },
        'status-latest-restore.json': {
          ok: true,
          checkedAt: '2026-12-27T03:31:00.000Z',
          objectName: 'daily-set-dokkit-docket-2026-12-24.dump',
          sizeBytes: 2048,
          rowCounts: { tasks: 12, meetings: 3 },
        },
      }),
    );

    expect(health.lastBackup).toMatchObject({
      date: '2026-12-24',
      objectName: 'daily-set-dokkit-docket-2026-12-24.dump',
      sizeBytes: 2048,
    });
    expect(health.lastRestore).toMatchObject({
      ok: true,
      rowCounts: { tasks: 12, meetings: 3 },
    });
  });

  it('returns empty status when files are missing or malformed', async () => {
    const health = await readBackupHealth(
      fakeAdmin({
        'status-latest-backup.json': 'not-json',
        'status-latest-restore.json': { checkedAt: '2026-12-27T03:31:00.000Z' },
      }),
    );
    expect(health).toEqual({ lastBackup: null, lastRestore: null });
  });
});
