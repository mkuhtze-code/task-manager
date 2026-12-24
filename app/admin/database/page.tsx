'use client';

import { useAdminSession } from '../AdminContext';
import { useAdminFetch } from '@/lib/admin/useAdminFetch';
import GoogleDriveBackupSettings from '@/components/admin/GoogleDriveBackupSettings';
import type { SystemState } from '@/lib/admin/types';

type Snapshot = {
  privacyNote: string;
  database: { state: SystemState; detail: string; notes: string[] };
  backup?: {
    lastBackup: { date: string; backedUpAt: string; bucket: string; objectName: string; sizeBytes: number; keptCopies?: number } | null;
    lastRestore: { ok: boolean; checkedAt: string; bucket: string; objectName: string; rowCounts: Record<string, number> } | null;
  } | null;
};

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function AdminDatabasePage() {
  const { session } = useAdminSession();
  const { data, loading, error } = useAdminFetch<Snapshot>('/api/admin/system-snapshot', session?.access_token);

  if (loading) return null;

  return (
    <div style={{ marginTop: 'var(--space-4)' }}>
      <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 12 }}>
        Database is reachable for Admin aggregates. No raw table browser or SQL console is provided.
      </p>
      {error && <p style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</p>}
      {data && (
        <div className="settings-panel" style={{ margin: 0 }}>
          <strong style={{ fontSize: 13 }}>Postgres</strong>
          <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '8px 0' }}>{data.database.detail}</p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--ink-muted)' }}>
            {data.database.notes.map((n) => (
              <li key={n} style={{ marginBottom: 4 }}>
                {n}
              </li>
            ))}
          </ul>
          <p style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 12 }}>{data.privacyNote}</p>

          <div style={{ borderTop: '1px solid var(--line)', marginTop: 16, paddingTop: 12 }}>
            <strong style={{ fontSize: 13 }}>Backups</strong>
            {data.backup?.lastBackup ? (
              <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '8px 0 4px' }}>
                Last backup: {formatTime(data.backup.lastBackup.backedUpAt)} · {formatBytes(data.backup.lastBackup.sizeBytes)} · {data.backup.lastBackup.objectName}
              </p>
            ) : (
              <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '8px 0 4px' }}>
                No backup record yet. The nightly job writes this line after it uploads a dump.
              </p>
            )}
            {data.backup?.lastRestore ? (
              <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '4px 0' }}>
                Last restore check: {formatTime(data.backup.lastRestore.checkedAt)} · {data.backup.lastRestore.objectName}
                {Object.keys(data.backup.lastRestore.rowCounts).length > 0
                  ? ` · ${Object.entries(data.backup.lastRestore.rowCounts).map(([key, count]) => `${key} ${count}`).join(' · ')}`
                  : ''}
              </p>
            ) : (
              <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '4px 0' }}>
                No restore check recorded yet. The weekly check writes this line after it loads the newest dump.
              </p>
            )}
            <p style={{ fontSize: 11, color: 'var(--ink-muted)', margin: 0 }}>
              Dumps stay in a private Supabase Storage bucket. Restore steps are in docs/operations/BACKUP_AND_RESTORE.md.
            </p>
          </div>
        </div>
      )}
      <GoogleDriveBackupSettings accessToken={session?.access_token} />
    </div>
  );
}
