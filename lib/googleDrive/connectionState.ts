// Shared rules for telling whether a stored Google Drive connection can
// actually use Drive. The OAuth grant can succeed with only OpenID/email
// scopes, so connection_status alone is not proof of Drive access.

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const GOOGLE_DRIVE_FULL_SCOPE = 'https://www.googleapis.com/auth/drive';

// Dokkit requests only the narrow drive.file scope and connects folders the
// user picks in Google Picker at any depth. A connection made with the old
// wider full-drive scope must reconnect so Google issues the narrower grant.
export const GOOGLE_DRIVE_FOLDER_SCOPES = [GOOGLE_DRIVE_FILE_SCOPE];

export const GOOGLE_DRIVE_RECONNECT_SCOPE_MESSAGE = 'Google Drive needs reconnecting to grant folder access.';
// Keep the scope-specific reconnect copy. The user reconnects once with Picker.
export const GOOGLE_DRIVE_RECONNECT_MESSAGE = 'Google Drive needs reconnecting.';

export type GoogleDriveConnectionRow = {
  connection_status?: string | null;
  scopes?: string | null;
  expires_at?: string | null;
  last_error?: string | null;
  refresh_token?: string | null;
};

export type GoogleDriveReconnectReason = 'missing_drive_scope' | 'connection_status' | 'token_expired';

export type GoogleDriveConnectionState = {
  has_drive_scope: boolean;
  token_stale: boolean;
  needs_reconnect: boolean;
  healthy: boolean;
  reconnect_reason: GoogleDriveReconnectReason | null;
};

export function googleDriveScopeList(scopes: string | null | undefined): string[] {
  return String(scopes || '').split(/\s+/).filter(Boolean);
}

export function hasGoogleDriveScope(scopes: string | null | undefined): boolean {
  return googleDriveScopeList(scopes).some((scope) => GOOGLE_DRIVE_FOLDER_SCOPES.includes(scope));
}

export function isGoogleDriveTokenStale(expiresAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!expiresAt) return true;
  const expiry = Date.parse(expiresAt);
  return !Number.isFinite(expiry) || expiry <= now + 60000;
}

export function describeGoogleDriveConnection(
  row: GoogleDriveConnectionRow,
  now: number = Date.now(),
): GoogleDriveConnectionState {
  const hasDriveScope = hasGoogleDriveScope(row.scopes);
  const tokenStale = isGoogleDriveTokenStale(row.expires_at, now);
  const statusConnected = row.connection_status === 'connected';
  const canRefresh = typeof row.refresh_token === 'string' && row.refresh_token.length > 0;
  let reason: GoogleDriveReconnectReason | null = null;
  if (!hasDriveScope) reason = 'missing_drive_scope';
  else if (!statusConnected) reason = 'connection_status';
  else if (tokenStale && !canRefresh) reason = 'token_expired';
  return {
    has_drive_scope: hasDriveScope,
    token_stale: tokenStale,
    needs_reconnect: reason !== null,
    healthy: reason === null,
    reconnect_reason: reason,
  };
}

export function googleDriveReconnectMessage(reason: GoogleDriveReconnectReason | string | null | undefined): string {
  if (reason === 'missing_drive_scope') return GOOGLE_DRIVE_RECONNECT_SCOPE_MESSAGE;
  return GOOGLE_DRIVE_RECONNECT_MESSAGE;
}
