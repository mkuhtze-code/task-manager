// Reads the small backup status files from the private backup bucket.
// This is a Storage object, not a database table, so the admin console can
// show the last backup and restore check without a schema change.

export const BACKUP_STATUS_BUCKET = 'database-backups';
export const BACKUP_STATUS_KEY = 'status-latest-backup.json';
export const RESTORE_STATUS_KEY = 'status-latest-restore.json';

export type BackupStatus = {
  date: string;
  backedUpAt: string;
  bucket: string;
  objectName: string;
  sizeBytes: number;
  sha256?: string;
  keptCopies?: number;
};

export type RestoreStatus = {
  ok: boolean;
  checkedAt: string;
  bucket: string;
  objectName: string;
  sizeBytes: number;
  rowCounts: Record<string, number>;
};

export type BackupHealth = {
  lastBackup: BackupStatus | null;
  lastRestore: RestoreStatus | null;
};

async function readJsonObject(admin: any, key: string): Promise<any | null> {
  try {
    const bucket = admin?.storage?.from?.(BACKUP_STATUS_BUCKET);
    if (!bucket?.download) return null;
    const result = await bucket.download(key);
    if (!result || result.error || !result.data) return null;
    const text = typeof result.data.text === 'function' ? await result.data.text() : '';
    if (!text) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function validBackup(value: any): BackupStatus | null {
  if (!value || typeof value.backedUpAt !== 'string' || typeof value.objectName !== 'string') return null;
  return {
    date: typeof value.date === 'string' ? value.date : '',
    backedUpAt: value.backedUpAt,
    bucket: typeof value.bucket === 'string' ? value.bucket : BACKUP_STATUS_BUCKET,
    objectName: value.objectName,
    sizeBytes: Number(value.sizeBytes) || 0,
    sha256: typeof value.sha256 === 'string' ? value.sha256 : undefined,
    keptCopies: Number.isFinite(Number(value.keptCopies)) ? Number(value.keptCopies) : undefined,
  };
}

function validRestore(value: any): RestoreStatus | null {
  if (!value || typeof value.checkedAt !== 'string' || typeof value.objectName !== 'string') return null;
  const rowCounts: Record<string, number> = {};
  if (value.rowCounts && typeof value.rowCounts === 'object') {
    for (const [key, count] of Object.entries(value.rowCounts)) {
      const numeric = Number(count);
      if (Number.isFinite(numeric)) rowCounts[key] = numeric;
    }
  }
  return {
    ok: value.ok === true,
    checkedAt: value.checkedAt,
    bucket: typeof value.bucket === 'string' ? value.bucket : BACKUP_STATUS_BUCKET,
    objectName: value.objectName,
    sizeBytes: Number(value.sizeBytes) || 0,
    rowCounts,
  };
}

export async function readBackupHealth(admin: any): Promise<BackupHealth> {
  const [backup, restore] = await Promise.all([
    readJsonObject(admin, BACKUP_STATUS_KEY),
    readJsonObject(admin, RESTORE_STATUS_KEY),
  ]);
  return {
    lastBackup: validBackup(backup),
    lastRestore: validRestore(restore),
  };
}
