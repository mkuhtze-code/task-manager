// Shared runner for the nightly cron and the manual "Back up to Drive now"
// action. A revoked or expired Google permission records a kind error so the
// Admin page can say "Google Drive needs reconnecting" without touching the
// Supabase Storage backup path.

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { DriveReconnectError, runGoogleDriveBackup, type DriveBackupRunResult } from '@/lib/backups/googleDriveBackup';
import {
  chooseBackupConnection,
  RECONNECT_DRIVE_MESSAGE,
  type DriveBackupConfig,
  type DriveBackupConnectionInput,
} from '@/lib/backups/driveSettings';
import { loadDriveBackupSetting, recordDriveBackupStatus } from '@/lib/backups/driveBackupStore';

export type DriveBackupTriggerResult =
  | { ok: true; skipped: 'disabled' }
  | { ok: true; backup: DriveBackupRunResult }
  | { ok: false; status: number; error: string; needsConnect?: true; needsReconnect?: true };

function safeMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : '';
  if (/No backup dump found|backup files for .* are incomplete|Google Drive could not open that folder|Choose a Google Drive folder/i.test(text)) {
    return text;
  }
  return 'Google Drive backup failed. Try again.';
}

export async function loadOwnedDriveConnections(userId: string): Promise<DriveBackupConnectionInput[]> {
  const { data, error } = await supabaseAdmin
    .from('google_drive_connections')
    .select('id, user_id, connected_email, connection_status, scopes, expires_at, refresh_token, last_error')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (error) throw new Error('Could not load Google Drive connections.');
  return (data ?? []) as DriveBackupConnectionInput[];
}

export async function runConfiguredDriveBackup(): Promise<DriveBackupTriggerResult> {
  const setting = await loadDriveBackupSetting();
  if (setting.error) return { ok: false, status: 500, error: setting.error };
  const config = setting.config;
  if (!config.enabled) return { ok: true, skipped: 'disabled' };

  if (!config.userId) {
    await recordDriveBackupStatus({ lastError: RECONNECT_DRIVE_MESSAGE }).catch(() => {});
    return { ok: false, status: 409, error: RECONNECT_DRIVE_MESSAGE, needsReconnect: true };
  }

  let rows: DriveBackupConnectionInput[];
  try {
    rows = await loadOwnedDriveConnections(config.userId);
  } catch (error) {
    const message = safeMessage(error);
    await recordDriveBackupStatus({ lastError: message }).catch(() => {});
    return { ok: false, status: 503, error: message };
  }

  const choice = chooseBackupConnection(rows, config.connectionId);
  if (!choice.ok) {
    await recordDriveBackupStatus({ lastError: choice.error }).catch(() => {});
    if ('needsConnect' in choice) return { ok: false, status: 409, error: choice.error, needsConnect: true };
    return { ok: false, status: 409, error: choice.error, needsReconnect: true };
  }

  try {
    const result = await runGoogleDriveBackup({ config, connection: choice.row });
    await recordDriveBackupStatus({
      connectionId: choice.connection.id,
      folderId: result.folderId,
      folderName: result.folderName,
      lastBackupAt: result.uploadedAt,
      lastObjectName: result.objectName,
      lastSizeBytes: result.sizeBytes,
      lastError: null,
    });
    return { ok: true, backup: result };
  } catch (error) {
    if (error instanceof DriveReconnectError) {
      await recordDriveBackupStatus({ lastError: RECONNECT_DRIVE_MESSAGE }).catch(() => {});
      return { ok: false, status: 409, error: RECONNECT_DRIVE_MESSAGE, needsReconnect: true };
    }
    const message = safeMessage(error);
    await recordDriveBackupStatus({ lastError: message }).catch(() => {});
    return { ok: false, status: 502, error: message };
  }
}

export function publicDriveBackupConfig(config: DriveBackupConfig) {
  return {
    enabled: config.enabled,
    connectionId: config.connectionId,
    folderId: config.folderId,
    folderName: config.folderName,
    lastBackupAt: config.lastBackupAt,
    lastObjectName: config.lastObjectName,
    lastSizeBytes: config.lastSizeBytes,
    lastError: config.lastError,
  };
}
