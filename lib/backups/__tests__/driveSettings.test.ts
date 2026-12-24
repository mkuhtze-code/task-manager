import { describe, expect, it } from 'vitest';
import {
  chooseBackupConnection,
  CONNECT_DRIVE_MESSAGE,
  describeDriveBackupConnection,
  emptyDriveBackupConfig,
  nextConfigAfterToggle,
  parseDriveBackupConfig,
  RECONNECT_DRIVE_MESSAGE,
  type DriveBackupConnectionInput,
} from '../driveSettings';

const HEALTHY = {
  id: 'conn-healthy',
  connected_email: 'owner@example.com',
  connection_status: 'connected',
  scopes: 'openid email https://www.googleapis.com/auth/drive.file',
  expires_at: '2099-01-01T00:00:00.000Z',
  refresh_token: 'encrypted-refresh-token',
};

const NEEDS_RECONNECT = {
  ...HEALTHY,
  id: 'conn-revoked',
  connection_status: 'needs_reauth',
};

const NO_SCOPE = {
  ...HEALTHY,
  id: 'conn-old',
  scopes: 'openid email https://www.googleapis.com/auth/drive',
};

describe('Google Drive backup settings', () => {
  it('keeps the switch off and asks to connect when no Drive account exists', () => {
    const choice = chooseBackupConnection([]);
    expect(choice.ok).toBe(false);
    if (!choice.ok) {
      expect(choice.needsConnect).toBe(true);
      expect(choice.error).toBe(CONNECT_DRIVE_MESSAGE);
    }
  });

  it('allows enabling only with a healthy drive.file connection', () => {
    const healthy = chooseBackupConnection([HEALTHY as DriveBackupConnectionInput]);
    expect(healthy.ok).toBe(true);
    if (healthy.ok) expect(healthy.connection.id).toBe('conn-healthy');

    const revoked = chooseBackupConnection([NEEDS_RECONNECT as DriveBackupConnectionInput]);
    expect(revoked.ok).toBe(false);
    if (!revoked.ok) {
      expect('needsReconnect' in revoked && revoked.needsReconnect).toBe(true);
      expect(revoked.error).toBe(RECONNECT_DRIVE_MESSAGE);
    }

    const oldScope = chooseBackupConnection([NO_SCOPE as DriveBackupConnectionInput]);
    expect(oldScope.ok).toBe(false);
    if (!oldScope.ok) expect(oldScope.error).toBe(RECONNECT_DRIVE_MESSAGE);
  });

  it('chooses the requested account and rejects an unknown one', () => {
    const rows = [HEALTHY, { ...NEEDS_RECONNECT, id: 'conn-two' }] as DriveBackupConnectionInput[];
    const picked = chooseBackupConnection(rows, 'conn-healthy');
    expect(picked.ok).toBe(true);
    const unknown = chooseBackupConnection(rows, 'conn-missing');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok && 'needsConnect' in unknown) expect(unknown.needsConnect).toBe(true);
  });

  it('turns a request for an unhealthy account into a reconnect message', () => {
    const rows = [HEALTHY, NEEDS_RECONNECT] as DriveBackupConnectionInput[];
    const choice = chooseBackupConnection(rows, 'conn-revoked');
    expect(choice.ok).toBe(false);
    if (!choice.ok && 'needsReconnect' in choice) {
      expect(choice.needsReconnect).toBe(true);
      expect(choice.error).toBe('Google Drive needs reconnecting');
    }
  });

  it('describes a connection without exposing token values', () => {
    const view = describeDriveBackupConnection(HEALTHY as DriveBackupConnectionInput);
    expect(view).toEqual({
      id: 'conn-healthy',
      connectedEmail: 'owner@example.com',
      healthy: true,
      needsReconnect: false,
      reconnectReason: null,
      status: 'connected',
      message: null,
    });
    expect(JSON.stringify(view)).not.toContain('encrypted-refresh-token');
  });

  it('can always turn the switch off, even when Drive needs reconnecting', () => {
    const current = {
      ...emptyDriveBackupConfig(),
      enabled: true,
      userId: 'user-1',
      connectionId: 'conn-revoked',
      folderId: 'folder-1',
      folderName: 'Dokkit Backups',
      lastError: RECONNECT_DRIVE_MESSAGE,
    };
    const off = nextConfigAfterToggle(current, { enabled: false });
    expect(off.enabled).toBe(false);
    expect(off.lastError).toBeNull();
    expect(off.folderId).toBe('folder-1');

    const on = nextConfigAfterToggle(off, { enabled: true, userId: 'user-1', connectionId: 'conn-healthy' });
    expect(on.enabled).toBe(true);
    expect(on.userId).toBe('user-1');
    expect(on.connectionId).toBe('conn-healthy');
  });

  it('normalises stored settings and defaults safely', () => {
    expect(parseDriveBackupConfig(null)).toEqual(emptyDriveBackupConfig());
    expect(parseDriveBackupConfig({
      enabled: true,
      userId: 'user-1',
      connectionId: 'conn-1',
      folderId: 'folder-1',
      folderName: 'Dokkit Backups',
      lastBackupAt: '2026-12-24T03:00:00.000Z',
      lastObjectName: 'daily-set-dokkit-docket-2026-12-24.dump',
      lastSizeBytes: 2048,
      lastError: '',
    })).toMatchObject({
      enabled: true,
      userId: 'user-1',
      connectionId: 'conn-1',
      folderId: 'folder-1',
      folderName: 'Dokkit Backups',
      lastSizeBytes: 2048,
      lastError: null,
    });
  });
});
