import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {
  requireAdmin,
  writeAdminAudit,
  loadDriveBackupSetting,
  saveDriveBackupSetting,
  loadOwnedDriveConnections,
  runConfiguredDriveBackup,
  resolveBackupFolderForConnection,
  verifyBackupFolderForConnection,
  DriveReconnectError,
} = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  writeAdminAudit: vi.fn(),
  loadDriveBackupSetting: vi.fn(),
  saveDriveBackupSetting: vi.fn(),
  loadOwnedDriveConnections: vi.fn(),
  runConfiguredDriveBackup: vi.fn(),
  resolveBackupFolderForConnection: vi.fn(),
  verifyBackupFolderForConnection: vi.fn(),
  DriveReconnectError: class DriveReconnectError extends Error {},
}));

vi.mock('@/lib/admin/requireAdmin', () => ({ requireAdmin }));
vi.mock('@/lib/admin/audit', () => ({ writeAdminAudit }));
vi.mock('@/lib/logError', () => ({ logError: vi.fn() }));
vi.mock('@/lib/backups/driveBackupStore', () => ({ loadDriveBackupSetting, saveDriveBackupSetting }));
vi.mock('@/lib/backups/driveBackupRunner', () => ({
  loadOwnedDriveConnections,
  runConfiguredDriveBackup,
  publicDriveBackupConfig: (config: Record<string, unknown>) => ({ ...config }),
}));
vi.mock('@/lib/backups/googleDriveBackup', () => ({
  DriveReconnectError,
  resolveBackupFolderForConnection,
  verifyBackupFolderForConnection,
}));

import { PATCH, POST } from '../route';

const emptyConfig = {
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

const healthyRow = {
  id: 'conn-healthy',
  user_id: 'admin-1',
  connected_email: 'owner@example.com',
  connection_status: 'connected',
  scopes: 'openid email https://www.googleapis.com/auth/drive.file',
  expires_at: '2099-01-01T00:00:00.000Z',
  refresh_token: 'encrypted-token',
};

function request(method: string, body?: unknown) {
  return new NextRequest('http://localhost/api/admin/backups/drive', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('Admin Google Drive backup route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'owner' });
    loadDriveBackupSetting.mockResolvedValue({ config: { ...emptyConfig }, exists: true, error: null });
    saveDriveBackupSetting.mockResolvedValue(undefined);
    loadOwnedDriveConnections.mockResolvedValue([]);
    writeAdminAudit.mockResolvedValue(undefined);
    resolveBackupFolderForConnection.mockResolvedValue({ id: 'folder-default', name: 'Dokkit Backups' });
    verifyBackupFolderForConnection.mockResolvedValue({ id: 'folder-picked', name: 'My Backups' });
    runConfiguredDriveBackup.mockResolvedValue({ ok: true, skipped: 'disabled' });
  });

  it('refuses to enable when Google Drive is not connected and says what to do', async () => {
    const res = await PATCH(request('PATCH', { enabled: true }));
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.needsConnect).toBe(true);
    expect(body.error).toBe('Connect Google Drive to use this.');
    expect(saveDriveBackupSetting).not.toHaveBeenCalled();
    expect(requireAdmin).toHaveBeenCalledWith(expect.anything(), 'settings.write');
  });

  it('turns the switch off even when Drive is revoked or missing', async () => {
    loadDriveBackupSetting.mockResolvedValue({
      config: { ...emptyConfig, enabled: true, userId: 'admin-1', connectionId: 'conn-revoked', folderId: 'folder-1', folderName: 'Dokkit Backups', lastError: 'Google Drive needs reconnecting' },
      exists: true,
      error: null,
    });
    const res = await PATCH(request('PATCH', { enabled: false }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.config.enabled).toBe(false);
    expect(saveDriveBackupSetting).toHaveBeenCalledWith(expect.objectContaining({ enabled: false, lastError: null }), 'admin-1');
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'settings.update', targetId: 'drive_backup' }));
  });

  it('enables with the default Dokkit Backups folder when a healthy connection exists', async () => {
    loadOwnedDriveConnections.mockResolvedValue([healthyRow]);
    const res = await PATCH(request('PATCH', { enabled: true, connectionId: 'conn-healthy' }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(resolveBackupFolderForConnection).toHaveBeenCalledWith('admin-1', 'conn-healthy', null);
    expect(saveDriveBackupSetting).toHaveBeenCalledWith(expect.objectContaining({
      enabled: true,
      userId: 'admin-1',
      connectionId: 'conn-healthy',
      folderId: 'folder-default',
      folderName: 'Dokkit Backups',
      lastError: null,
    }), 'admin-1');
    expect(body.config.enabled).toBe(true);
    expect(body.folderUrl).toContain('folder-default');
    expect(JSON.stringify(body)).not.toContain('encrypted-token');
  });

  it('uses a picked folder only after checking it can be opened', async () => {
    loadOwnedDriveConnections.mockResolvedValue([healthyRow]);
    const res = await PATCH(request('PATCH', { enabled: true, connectionId: 'conn-healthy', folderId: 'folder-picked' }));
    expect(res.status).toBe(200);
    expect(verifyBackupFolderForConnection).toHaveBeenCalledWith('admin-1', 'conn-healthy', 'folder-picked');
    expect(saveDriveBackupSetting).toHaveBeenCalledWith(expect.objectContaining({ folderId: 'folder-picked', folderName: 'My Backups' }), 'admin-1');
  });

  it('does not enable when the connection needs reconnecting', async () => {
    loadOwnedDriveConnections.mockResolvedValue([{ ...healthyRow, connection_status: 'needs_reauth' }]);
    const res = await PATCH(request('PATCH', { enabled: true, connectionId: 'conn-healthy' }));
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.needsReconnect).toBe(true);
    expect(body.error).toBe('Google Drive needs reconnecting');
    expect(saveDriveBackupSetting).not.toHaveBeenCalled();
  });

  it('manual run says to turn the switch on first when disabled', async () => {
    const res = await POST(request('POST'));
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.error).toContain('Turn on Also back up to Google Drive first.');
  });
});
