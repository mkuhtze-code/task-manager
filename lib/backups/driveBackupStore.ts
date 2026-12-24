// Reads and writes the single admin_system_settings row that stores the Google
// Drive backup switch, chosen folder and last run status. No new table is used.

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  DRIVE_BACKUP_SETTING_KEY,
  emptyDriveBackupConfig,
  parseDriveBackupConfig,
  type DriveBackupConfig,
} from '@/lib/backups/driveSettings';

export type DriveBackupSetting = {
  config: DriveBackupConfig;
  exists: boolean;
  error: string | null;
};

export async function loadDriveBackupSetting(): Promise<DriveBackupSetting> {
  const { data, error } = await supabaseAdmin
    .from('admin_system_settings')
    .select('value')
    .eq('key', DRIVE_BACKUP_SETTING_KEY)
    .maybeSingle();
  if (error) {
    return { config: emptyDriveBackupConfig(), exists: false, error: 'Could not load the Google Drive backup setting.' };
  }
  return {
    config: data ? parseDriveBackupConfig((data as { value?: unknown }).value) : emptyDriveBackupConfig(),
    exists: Boolean(data),
    error: null,
  };
}

export async function saveDriveBackupSetting(
  config: DriveBackupConfig,
  updatedBy?: string | null,
): Promise<void> {
  const now = new Date().toISOString();
  if (updatedBy !== undefined) {
    const { error } = await supabaseAdmin
      .from('admin_system_settings')
      .upsert({
        key: DRIVE_BACKUP_SETTING_KEY,
        value: config,
        description: 'Google Drive database backup destination and last run status.',
        updated_by: updatedBy,
        updated_at: now,
      }, { onConflict: 'key' });
    if (error) throw new Error('Could not save the Google Drive backup setting.');
    return;
  }

  const { data } = await supabaseAdmin
    .from('admin_system_settings')
    .select('key')
    .eq('key', DRIVE_BACKUP_SETTING_KEY)
    .maybeSingle();
  if (data) {
    const { error } = await supabaseAdmin
      .from('admin_system_settings')
      .update({ value: config, updated_at: now })
      .eq('key', DRIVE_BACKUP_SETTING_KEY);
    if (error) throw new Error('Could not save the Google Drive backup status.');
  } else {
    const { error } = await supabaseAdmin
      .from('admin_system_settings')
      .insert({
        key: DRIVE_BACKUP_SETTING_KEY,
        value: config,
        description: 'Google Drive database backup destination and last run status.',
        updated_at: now,
      });
    if (error) throw new Error('Could not save the Google Drive backup status.');
  }
}

export async function recordDriveBackupStatus(patch: Partial<DriveBackupConfig>): Promise<void> {
  const current = await loadDriveBackupSetting();
  if (current.error) throw new Error(current.error);
  await saveDriveBackupSetting({ ...current.config, ...patch });
}
