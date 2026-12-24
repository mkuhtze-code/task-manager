// Settings and connection rules for the Google Drive backup destination.
// The switch stays off unless a healthy Google Drive connection exists.

import {
  describeGoogleDriveConnection,
  googleDriveReconnectMessage,
  type GoogleDriveConnectionRow,
} from '@/lib/googleDrive/connectionState';

export const DRIVE_BACKUP_SETTING_KEY = 'drive_backup';
export const CONNECT_DRIVE_MESSAGE = 'Connect Google Drive to use this.';
export const RECONNECT_DRIVE_MESSAGE = 'Google Drive needs reconnecting';

export type DriveBackupConfig = {
  enabled: boolean;
  userId: string | null;
  connectionId: string | null;
  folderId: string | null;
  folderName: string | null;
  lastBackupAt: string | null;
  lastObjectName: string | null;
  lastSizeBytes: number | null;
  lastError: string | null;
};

export type DriveBackupConnectionInput = GoogleDriveConnectionRow & {
  id: string;
  user_id: string;
  connected_email?: string | null;
};

export type DriveBackupConnectionView = {
  id: string;
  connectedEmail: string | null;
  healthy: boolean;
  needsReconnect: boolean;
  reconnectReason: string | null;
  status: string;
  message: string | null;
};

export function emptyDriveBackupConfig(): DriveBackupConfig {
  return {
    enabled: false,
    userId: null,
    connectionId: null,
    folderId: null,
    folderName: null,
    lastBackupAt: null,
    lastObjectName: null,
    lastSizeBytes: null,
    lastError: null,
  };
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

export function parseDriveBackupConfig(value: unknown): DriveBackupConfig {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const size = Number(raw.lastSizeBytes);
  return {
    enabled: raw.enabled === true,
    userId: stringOrNull(raw.userId),
    connectionId: stringOrNull(raw.connectionId),
    folderId: stringOrNull(raw.folderId),
    folderName: stringOrNull(raw.folderName),
    lastBackupAt: stringOrNull(raw.lastBackupAt),
    lastObjectName: stringOrNull(raw.lastObjectName),
    lastSizeBytes: Number.isFinite(size) && size > 0 ? size : null,
    lastError: stringOrNull(raw.lastError),
  };
}

export function describeDriveBackupConnection(
  row: DriveBackupConnectionInput,
  now: number = Date.now(),
): DriveBackupConnectionView {
  const state = describeGoogleDriveConnection(row, now);
  return {
    id: row.id,
    connectedEmail: typeof row.connected_email === 'string' ? row.connected_email : null,
    healthy: state.healthy,
    needsReconnect: state.needs_reconnect,
    reconnectReason: state.reconnect_reason,
    status: !row.refresh_token || row.connection_status === 'needs_reauth'
      ? 'needs_reconnect'
      : state.healthy ? 'connected' : 'needs_reconnect',
    message: state.healthy ? null : googleDriveReconnectMessage(state.reconnect_reason),
  };
}

export type BackupConnectionChoice =
  | { ok: true; connection: DriveBackupConnectionView; row: DriveBackupConnectionInput }
  | { ok: false; error: string; needsConnect: true }
  | { ok: false; error: string; needsReconnect: true };

export function chooseBackupConnection(
  rows: DriveBackupConnectionInput[],
  connectionId?: string | null,
  now: number = Date.now(),
): BackupConnectionChoice {
  if (!rows.length) return { ok: false, error: CONNECT_DRIVE_MESSAGE, needsConnect: true };
  const views = rows.map((row) => ({ row, view: describeDriveBackupConnection(row, now) }));
  const match = connectionId
    ? views.find((item) => item.view.id === connectionId)
    : views.find((item) => item.view.healthy) ?? views[0];
  if (!match) {
    return { ok: false, error: 'That Google Drive account was not found. Reconnect Google Drive and try again.', needsConnect: true };
  }
  if (!match.view.healthy) {
    return { ok: false, error: RECONNECT_DRIVE_MESSAGE, needsReconnect: true };
  }
  return { ok: true, connection: match.view, row: match.row };
}

export function nextConfigAfterToggle(
  current: DriveBackupConfig,
  args: { enabled: boolean; connectionId?: string | null; userId?: string | null },
): DriveBackupConfig {
  if (!args.enabled) return { ...current, enabled: false, lastError: null };
  return {
    ...current,
    enabled: true,
    userId: args.userId ?? current.userId,
    connectionId: args.connectionId ?? current.connectionId,
  };
}
