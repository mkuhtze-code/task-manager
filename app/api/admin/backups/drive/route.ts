import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { logError } from '@/lib/logError';
import {
  chooseBackupConnection,
  describeDriveBackupConnection,
  DRIVE_BACKUP_SETTING_KEY,
  CONNECT_DRIVE_MESSAGE,
  RECONNECT_DRIVE_MESSAGE,
  type DriveBackupConfig,
} from '@/lib/backups/driveSettings';
import { loadDriveBackupSetting, saveDriveBackupSetting } from '@/lib/backups/driveBackupStore';
import {
  loadOwnedDriveConnections,
  publicDriveBackupConfig,
  runConfiguredDriveBackup,
} from '@/lib/backups/driveBackupRunner';
import {
  DriveReconnectError,
  resolveBackupFolderForConnection,
  verifyBackupFolderForConnection,
} from '@/lib/backups/googleDriveBackup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function stateResponse(config: DriveBackupConfig, rows: Awaited<ReturnType<typeof loadOwnedDriveConnections>>) {
  const connections = rows.map((row) => describeDriveBackupConnection(row));
  const selected = config.connectionId
    ? connections.find((item) => item.id === config.connectionId) ?? null
    : connections.find((item) => item.healthy) ?? connections[0] ?? null;
  const message = !connections.length
    ? CONNECT_DRIVE_MESSAGE
    : selected && !selected.healthy
      ? RECONNECT_DRIVE_MESSAGE
      : null;
  return {
    config: publicDriveBackupConfig(config),
    connections,
    selectedConnectionId: selected?.id ?? null,
    canUse: connections.some((item) => item.healthy),
    message,
    folderUrl: config.folderId ? 'https://drive.google.com/drive/folders/' + encodeURIComponent(config.folderId) : null,
  };
}

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  try {
    const [setting, rows] = await Promise.all([
      loadDriveBackupSetting(),
      loadOwnedDriveConnections(access.userId),
    ]);
    if (setting.error) return NextResponse.json({ error: setting.error }, { status: 503 });
    return NextResponse.json(stateResponse(setting.config, rows));
  } catch (error) {
    await logError('server', 'admin:drive-backup:view', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load the Google Drive backup settings.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const access = await requireAdmin(req, 'settings.write');
  if (!access.ok) return access.response;
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });
  }

  try {
    const [setting, rows] = await Promise.all([
      loadDriveBackupSetting(),
      loadOwnedDriveConnections(access.userId),
    ]);
    if (setting.error) return NextResponse.json({ error: setting.error }, { status: 503 });
    const current = setting.config;
    const hasConnectionInput = Object.prototype.hasOwnProperty.call(body, 'connectionId');
    const hasFolderInput = Object.prototype.hasOwnProperty.call(body, 'folderId');
    const requestedConnectionId = hasConnectionInput && (typeof body.connectionId === 'string' || body.connectionId === null)
      ? body.connectionId as string | null
      : current.connectionId;
    const nextEnabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled;

    if (!nextEnabled) {
      const next: DriveBackupConfig = {
        ...current,
        enabled: false,
        connectionId: hasConnectionInput ? requestedConnectionId : current.connectionId,
        lastError: null,
      };
      await saveDriveBackupSetting(next, access.userId);
      await writeAdminAudit({
        actorId: access.userId,
        action: 'settings.update',
        targetType: 'setting',
        targetId: DRIVE_BACKUP_SETTING_KEY,
        targetLabel: 'Google Drive backup',
        before: publicDriveBackupConfig(current),
        after: publicDriveBackupConfig(next),
      });
      return NextResponse.json({ ok: true, ...stateResponse(next, rows) });
    }

    const choice = chooseBackupConnection(rows, requestedConnectionId);
    if (!choice.ok) {
      return NextResponse.json(choice, { status: 409 });
    }

    const connectionId = choice.connection.id;
    const connectionChanged = hasConnectionInput && connectionId !== current.connectionId;
    let folder: { id: string; name: string };
    try {
      if (hasFolderInput) {
        const folderId = typeof body.folderId === 'string' ? body.folderId.trim() : '';
        folder = folderId
          ? await verifyBackupFolderForConnection(access.userId, connectionId, folderId)
          : await resolveBackupFolderForConnection(access.userId, connectionId, null);
      } else if (current.folderId && !connectionChanged) {
        folder = await resolveBackupFolderForConnection(access.userId, connectionId, current.folderId);
      } else {
        folder = await resolveBackupFolderForConnection(access.userId, connectionId, null);
      }
    } catch (error) {
      if (error instanceof DriveReconnectError) {
        const next = { ...current, enabled: current.enabled, lastError: RECONNECT_DRIVE_MESSAGE };
        await saveDriveBackupSetting(next, access.userId).catch(() => {});
        return NextResponse.json({ error: RECONNECT_DRIVE_MESSAGE, needsReconnect: true }, { status: 409 });
      }
      const message = error instanceof Error && /Choose a Google Drive folder|Google Drive could not open that folder/i.test(error.message)
        ? error.message
        : 'Google Drive could not open the backup folder. Try again.';
      return NextResponse.json({ error: message }, { status: 422 });
    }

    const next: DriveBackupConfig = {
      ...current,
      enabled: true,
      userId: access.userId,
      connectionId,
      folderId: folder.id,
      folderName: folder.name,
      lastError: null,
    };
    await saveDriveBackupSetting(next, access.userId);
    await writeAdminAudit({
      actorId: access.userId,
      action: 'settings.update',
      targetType: 'setting',
      targetId: DRIVE_BACKUP_SETTING_KEY,
      targetLabel: 'Google Drive backup',
      before: publicDriveBackupConfig(current),
      after: publicDriveBackupConfig(next),
    });
    return NextResponse.json({ ok: true, ...stateResponse(next, rows) });
  } catch (error) {
    await logError('server', 'admin:drive-backup:update', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not save the Google Drive backup setting.' }, { status: 500 });
  }
}

/** Manual "Back up to Drive now" action. */
export async function POST(req: NextRequest) {
  const access = await requireAdmin(req, 'settings.write');
  if (!access.ok) return access.response;
  try {
    const result = await runConfiguredDriveBackup();
    if (result.ok) {
      if ('skipped' in result) {
        return NextResponse.json({ error: 'Turn on Also back up to Google Drive first.' }, { status: 409 });
      }
      return NextResponse.json({ ok: true, backup: result.backup });
    }
    return NextResponse.json(result, { status: result.status });
  } catch (error) {
    await logError('server', 'admin:drive-backup:run', error, {}, access.userId);
    return NextResponse.json({ error: 'Google Drive backup failed. Try again.' }, { status: 500 });
  }
}
