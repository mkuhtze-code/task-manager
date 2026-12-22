import { describe, expect, it } from 'vitest';
import {
  describeGoogleDriveConnection,
  hasGoogleDriveScope,
  isGoogleDriveTokenStale,
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_DRIVE_FULL_SCOPE,
  GOOGLE_DRIVE_READONLY_SCOPE,
  GOOGLE_DRIVE_RECONNECT_SCOPE_MESSAGE,
  googleDriveReconnectMessage,
} from '@/lib/googleDrive/connectionState';

const NOW = Date.parse('2026-12-22T12:00:00.000Z');
const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2026-12-11T22:10:00.000Z';

describe('Google Drive connection state', () => {
  it('flags a connected row that lacks the Drive scope', () => {
    const state = describeGoogleDriveConnection({
      connection_status: 'connected',
      scopes: 'openid https://www.googleapis.com/auth/userinfo.email',
      expires_at: PAST,
      refresh_token: 'encrypted-refresh',
    }, NOW);
    expect(state.has_drive_scope).toBe(false);
    expect(state.token_stale).toBe(true);
    expect(state.needs_reconnect).toBe(true);
    expect(state.healthy).toBe(false);
    expect(state.reconnect_reason).toBe('missing_drive_scope');
  });

  it('requires only the narrow drive.file scope for picked folders and Job folder creation', () => {
    const fileState = describeGoogleDriveConnection({
      connection_status: 'connected',
      scopes: 'openid email ' + GOOGLE_DRIVE_FILE_SCOPE,
      expires_at: FUTURE,
      refresh_token: 'encrypted-refresh',
    }, NOW);
    expect(fileState).toEqual({
      has_drive_scope: true,
      token_stale: false,
      needs_reconnect: false,
      healthy: true,
      reconnect_reason: null,
    });
    expect(hasGoogleDriveScope('openid email ' + GOOGLE_DRIVE_FILE_SCOPE)).toBe(true);
    // The old full-drive grant is wider than Dokkit now asks for.
    expect(hasGoogleDriveScope('openid email ' + GOOGLE_DRIVE_FULL_SCOPE)).toBe(false);
    // drive.readonly cannot create Job folders.
    expect(hasGoogleDriveScope('openid email ' + GOOGLE_DRIVE_READONLY_SCOPE)).toBe(false);
    expect(hasGoogleDriveScope('openid email')).toBe(false);
    expect(hasGoogleDriveScope(null)).toBe(false);
  });

  it('flags an old full-drive connection for reconnect so Drive narrows to drive.file', () => {
    const state = describeGoogleDriveConnection({
      connection_status: 'connected',
      scopes: 'openid email ' + GOOGLE_DRIVE_FULL_SCOPE,
      expires_at: FUTURE,
      refresh_token: 'encrypted-refresh',
    }, NOW);
    expect(state.has_drive_scope).toBe(false);
    expect(state.needs_reconnect).toBe(true);
    expect(state.reconnect_reason).toBe('missing_drive_scope');
  });

  it('keeps a connection with a stale token usable when it can refresh', () => {
    const state = describeGoogleDriveConnection({
      connection_status: 'connected',
      scopes: GOOGLE_DRIVE_FILE_SCOPE,
      expires_at: PAST,
      refresh_token: 'encrypted-refresh',
    }, NOW);
    expect(state.token_stale).toBe(true);
    expect(state.needs_reconnect).toBe(false);
    expect(state.healthy).toBe(true);
  });

  it('flags a stale token with no refresh token for reconnect', () => {
    const state = describeGoogleDriveConnection({
      connection_status: 'connected',
      scopes: GOOGLE_DRIVE_FILE_SCOPE,
      expires_at: PAST,
      refresh_token: null,
    }, NOW);
    expect(state.token_stale).toBe(true);
    expect(state.needs_reconnect).toBe(true);
    expect(state.healthy).toBe(false);
    expect(state.reconnect_reason).toBe('token_expired');
  });

  it('flags a non-connected status as needing reconnect', () => {
    const state = describeGoogleDriveConnection({
      connection_status: 'needs_reauth',
      scopes: GOOGLE_DRIVE_FILE_SCOPE,
      expires_at: FUTURE,
      refresh_token: 'encrypted-refresh',
    }, NOW);
    expect(state.needs_reconnect).toBe(true);
    expect(state.healthy).toBe(false);
    expect(state.reconnect_reason).toBe('connection_status');
  });

  it('treats a missing or invalid expiry as stale', () => {
    expect(isGoogleDriveTokenStale(null, NOW)).toBe(true);
    expect(isGoogleDriveTokenStale('not-a-date', NOW)).toBe(true);
    expect(isGoogleDriveTokenStale(new Date(NOW + 30000).toISOString(), NOW)).toBe(true);
    expect(isGoogleDriveTokenStale(new Date(NOW + 120000).toISOString(), NOW)).toBe(false);
  });

  it('gives a scope-specific reconnect message', () => {
    expect(googleDriveReconnectMessage('missing_drive_scope')).toBe(GOOGLE_DRIVE_RECONNECT_SCOPE_MESSAGE);
    expect(GOOGLE_DRIVE_RECONNECT_SCOPE_MESSAGE).toMatch(/reconnecting to grant folder access/);
  });
});
