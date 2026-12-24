// Uploads the newest Supabase Storage backup dumps to the user's chosen
// Google Drive folder and rotates only files Dokkit created there.

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getGoogleDriveAccessToken } from '@/lib/googleDrive/client';
import { ensureDriveFolder, getDriveFolder, DRIVE_FOLDER_MIME } from '@/lib/googleDrive/files';
import { describeGoogleDriveConnection } from '@/lib/googleDrive/connectionState';
import {
  authCompanionBackupName,
  buildDriveReadme,
  DRIVE_BACKUP_FOLDER_NAME,
  DRIVE_BACKUP_MARKER,
  DRIVE_BACKUP_KIND,
  DRIVE_BACKUP_DATE,
  DRIVE_BACKUP_README_NAME,
  driveDumpAppProperties,
  isDokkitCreatedDump,
  isDokkitCreatedReadme,
  newestDailySetBackupName,
  parseDriveDumpName,
  planDriveRetention,
  type DriveBackupKind,
  type DriveFileLike,
} from '@/lib/backups/driveRotation';
import { RECONNECT_DRIVE_MESSAGE, type DriveBackupConfig } from '@/lib/backups/driveSettings';

export const BACKUP_STORAGE_BUCKET = 'database-backups';

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

type DriveConnectionRow = {
  id: string;
  user_id: string;
  connected_email?: string | null;
  connection_status?: string | null;
  scopes?: string | null;
  expires_at?: string | null;
  refresh_token?: string | null;
  last_error?: string | null;
};

export class DriveReconnectError extends Error {
  constructor(message = RECONNECT_DRIVE_MESSAGE) {
    super(message);
    this.name = 'DriveReconnectError';
  }
}

class DriveHttpError extends Error {
  status: number;
  detail: string;
  constructor(message: string, status: number, detail = '') {
    super(message);
    this.name = 'DriveHttpError';
    this.status = status;
    this.detail = detail;
  }
}

type DriveApiFile = DriveFileLike & {
  mimeType?: string;
  size?: string;
  modifiedTime?: string;
  trashed?: boolean;
};

function driveAuth(token: string): HeadersInit {
  return { Authorization: 'Bearer ' + token };
}

function isReconnectStatus(error: DriveHttpError): boolean {
  return error.status === 401
    || (error.status === 403 && /insufficientPermissions|authError|ACCESS_TOKEN_SCOPE_INSUFFICIENT|forbidden/i.test(error.detail));
}

async function markConnectionNeedsReconnect(userId: string, connectionId: string) {
  await supabaseAdmin.from('google_drive_connections')
    .update({
      connection_status: 'needs_reauth',
      last_error: 'Google authorisation expired or was revoked.',
      updated_at: new Date().toISOString(),
    })
    .eq('id', connectionId)
    .eq('user_id', userId);
}

async function driveRequest(token: string, url: string, init: RequestInit, label: string): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), ...driveAuth(token) },
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new DriveHttpError(`${label} failed (${response.status}) ${detail.slice(0, 180)}`, response.status, detail);
  }
  return response;
}

async function listFolderFiles(token: string, folderId: string): Promise<DriveApiFile[]> {
  const escaped = folderId.replace(/'/g, "\\'");
  const query = `'${escaped}' in parents and trashed = false`;
  const files: DriveApiFile[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({
      q: query,
      fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,appProperties)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      spaces: 'drive',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const response = await driveRequest(token, `${DRIVE_API}?${params.toString()}`, { method: 'GET' }, 'Google Drive folder listing');
    const payload = await response.json().catch(() => ({})) as { files?: DriveApiFile[]; nextPageToken?: string };
    files.push(...(payload.files ?? []));
    pageToken = payload.nextPageToken ?? '';
    if (!pageToken) break;
  }
  return files;
}

async function createDriveFile(
  token: string,
  folderId: string,
  name: string,
  buffer: Buffer,
  contentType: string,
  appProperties: Record<string, string>,
) {
  const metadata = { name, parents: [folderId], appProperties };
  const init = await driveRequest(
    token,
    `${DRIVE_UPLOAD_API}?uploadType=resumable&supportsAllDrives=true&fields=id,name,size,appProperties`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': contentType,
        'X-Upload-Content-Length': String(buffer.length),
      },
      body: JSON.stringify(metadata),
    },
    'Google Drive upload start',
  );
  const uploadUrl = init.headers.get('location');
  if (!uploadUrl) throw new Error('Google Drive did not return an upload address.');
  const uploaded = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType, 'Content-Length': String(buffer.length) },
    body: new Uint8Array(buffer),
    cache: 'no-store',
    signal: AbortSignal.timeout(120000),
  });
  if (!uploaded.ok) {
    const detail = await uploaded.text().catch(() => '');
    throw new DriveHttpError(`Google Drive upload failed (${uploaded.status}) ${detail.slice(0, 180)}`, uploaded.status, detail);
  }
  const file = await uploaded.json().catch(() => null) as { id?: string; name?: string } | null;
  if (!file?.id) throw new Error('Google Drive did not return the uploaded file.');
  return file;
}

async function updateDriveFileContent(
  token: string,
  fileId: string,
  buffer: Buffer,
  contentType: string,
  name?: string,
  appProperties?: Record<string, string>,
) {
  await driveRequest(
    token,
    `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true&fields=id,name,size`,
    { method: 'PATCH', headers: { 'Content-Type': contentType }, body: new Uint8Array(buffer) },
    'Google Drive backup update',
  );
  if (name || appProperties) {
    await driveRequest(
      token,
      `${DRIVE_API}/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,name,size,appProperties`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(name ? { name } : {}), ...(appProperties ? { appProperties } : {}) }),
      },
      'Google Drive backup update details',
    );
  }
}

async function renameDriveFile(token: string, fileId: string, name: string) {
  await driveRequest(
    token,
    `${DRIVE_API}/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,name`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) },
    'Google Drive backup rename',
  );
}

async function deleteDriveFile(token: string, fileId: string) {
  const response = await fetch(`${DRIVE_API}/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'DELETE',
    headers: driveAuth(token),
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (response.ok || response.status === 404) return;
  const detail = await response.text().catch(() => '');
  throw new DriveHttpError(`Google Drive old backup delete failed (${response.status}) ${detail.slice(0, 180)}`, response.status, detail);
}

export async function resolveBackupFolder(token: string, folderId: string | null): Promise<{ id: string; name: string }> {
  if (folderId) {
    const existing = await getDriveFolder(token, folderId);
    if (existing && existing.mimeType === DRIVE_FOLDER_MIME) {
      return { id: existing.id, name: existing.name };
    }
  }
  const ensured = await ensureDriveFolder(token, 'root', DRIVE_BACKUP_FOLDER_NAME);
  return { id: ensured.folder.id, name: ensured.folder.name };
}

export async function verifyBackupFolder(token: string, folderId: string): Promise<{ id: string; name: string }> {
  const folder = await getDriveFolder(token, folderId);
  if (!folder) throw new Error('Google Drive could not open that folder. Choose it again or use Dokkit Backups.');
  if (folder.mimeType !== DRIVE_FOLDER_MIME) throw new Error('Choose a Google Drive folder, not a file.');
  return { id: folder.id, name: folder.name };
}

export async function resolveBackupFolderForConnection(
  userId: string,
  connectionId: string,
  folderId: string | null,
): Promise<{ id: string; name: string }> {
  const token = await getGoogleDriveAccessToken(userId, connectionId);
  try {
    return await resolveBackupFolder(token, folderId);
  } catch (error) {
    if ((error instanceof DriveHttpError && isReconnectStatus(error))
      || (error instanceof Error && /\((401|403)\)|needs to be reconnected|insufficientPermissions/i.test(error.message))) {
      await markConnectionNeedsReconnect(userId, connectionId);
      throw new DriveReconnectError();
    }
    throw error;
  }
}

export async function verifyBackupFolderForConnection(
  userId: string,
  connectionId: string,
  folderId: string,
): Promise<{ id: string; name: string }> {
  const token = await getGoogleDriveAccessToken(userId, connectionId);
  try {
    return await verifyBackupFolder(token, folderId);
  } catch (error) {
    if ((error instanceof DriveHttpError && isReconnectStatus(error))
      || (error instanceof Error && /\((401|403)\)|needs to be reconnected|insufficientPermissions/i.test(error.message))) {
      await markConnectionNeedsReconnect(userId, connectionId);
      throw new DriveReconnectError();
    }
    throw error;
  }
}

async function loadStorageBackupNames(): Promise<string[]> {
  const { data, error } = await supabaseAdmin.storage.from(BACKUP_STORAGE_BUCKET).list('', { limit: 1000 });
  if (error) throw new Error('Could not read the Supabase backup bucket.');
  return (data ?? []).map((entry) => entry.name).filter((name): name is string => typeof name === 'string');
}

async function downloadStorageBackup(name: string): Promise<Buffer> {
  const { data, error } = await supabaseAdmin.storage.from(BACKUP_STORAGE_BUCKET).download(name);
  if (error || !data) throw new Error(`Could not download the backup file ${name} from Supabase Storage.`);
  return Buffer.from(await data.arrayBuffer());
}

function findExisting(
  files: DriveApiFile[],
  date: string,
  kind: DriveBackupKind,
): DriveApiFile | null {
  const byMarker = files.find((file) => {
    if (!isDokkitCreatedDump(file)) return false;
    const props = file.appProperties ?? {};
    return props[DRIVE_BACKUP_KIND] === kind && props[DRIVE_BACKUP_DATE] === date;
  });
  if (byMarker) return byMarker;
  return files.find((file) => {
    if (!isDokkitCreatedDump(file)) return false;
    const parsed = parseDriveDumpName(file.name);
    return parsed?.date === date && parsed.kind === kind;
  }) ?? null;
}

export type DriveBackupRunResult = {
  ok: true;
  date: string;
  folderId: string;
  folderName: string;
  objectName: string;
  authObjectName: string;
  sizeBytes: number;
  authSizeBytes: number;
  keptDates: number;
  uploadedAt: string;
};

export async function runGoogleDriveBackup(args: {
  config: DriveBackupConfig;
  connection: DriveConnectionRow;
}): Promise<DriveBackupRunResult> {
  const { config, connection } = args;
  if (!config.connectionId) throw new DriveReconnectError();
  const state = describeGoogleDriveConnection(connection);
  if (!state.healthy) throw new DriveReconnectError();

  let token: string;
  try {
    token = await getGoogleDriveAccessToken(connection.user_id, connection.id);
  } catch (error) {
    if (error instanceof Error && /reconnect/i.test(error.message)) throw new DriveReconnectError();
    throw error;
  }

  try {
    const folder = await resolveBackupFolder(token, config.folderId);

    const names = await loadStorageBackupNames();
    const objectName = newestDailySetBackupName(names);
    if (!objectName) {
      throw new Error('No backup dump found in Supabase Storage yet. Run the nightly backup first.');
    }
    const parsed = parseDriveDumpName(objectName);
    const authObjectName = authCompanionBackupName(objectName);
    if (!parsed || !authObjectName || !names.includes(authObjectName)) {
      throw new Error(`The backup files for ${objectName} are incomplete in Supabase Storage. Run the nightly backup again.`);
    }

    const [appBuffer, authBuffer] = await Promise.all([
      downloadStorageBackup(objectName),
      downloadStorageBackup(authObjectName),
    ]);

    let files = await listFolderFiles(token, folder.id);
    const appFile = findExisting(files, parsed.date, 'app');
    const authFile = findExisting(files, parsed.date, 'auth');
    if (appFile) {
      await updateDriveFileContent(token, appFile.id, appBuffer, 'application/octet-stream', undefined, driveDumpAppProperties(parsed.date, 'app'));
    } else {
      await createDriveFile(token, folder.id, `daily-set-${appFileBase(parsed.date, 'app')}`, appBuffer, 'application/octet-stream', driveDumpAppProperties(parsed.date, 'app'));
    }
    if (authFile) {
      await updateDriveFileContent(token, authFile.id, authBuffer, 'application/octet-stream', undefined, driveDumpAppProperties(parsed.date, 'auth'));
    } else {
      await createDriveFile(token, folder.id, `daily-set-${appFileBase(parsed.date, 'auth')}`, authBuffer, 'application/octet-stream', driveDumpAppProperties(parsed.date, 'auth'));
    }

    const readmeText = buildDriveReadme({ date: parsed.date, accountEmail: connection.connected_email ?? null });
    const readmeBuffer = Buffer.from(readmeText, 'utf8');
    const readmeProperties = { [DRIVE_BACKUP_MARKER]: 'true', [DRIVE_BACKUP_KIND]: 'readme', [DRIVE_BACKUP_DATE]: parsed.date };
    const currentFiles = await listFolderFiles(token, folder.id);
    const readme = currentFiles.find(isDokkitCreatedReadme);
    if (readme) {
      await updateDriveFileContent(token, readme.id, readmeBuffer, 'text/plain; charset=utf-8', DRIVE_BACKUP_README_NAME, readmeProperties);
    } else {
      await createDriveFile(token, folder.id, DRIVE_BACKUP_README_NAME, readmeBuffer, 'text/plain; charset=utf-8', readmeProperties);
    }

    files = await listFolderFiles(token, folder.id);
    const rotation = planDriveRetention(files);
    for (const move of rotation.moves) await renameDriveFile(token, move.id, move.to);
    for (const remove of rotation.deletes) await deleteDriveFile(token, remove.id);

    return {
      ok: true,
      date: parsed.date,
      folderId: folder.id,
      folderName: folder.name,
      objectName,
      authObjectName,
      sizeBytes: appBuffer.length,
      authSizeBytes: authBuffer.length,
      keptDates: rotation.keptDates,
      uploadedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof DriveReconnectError) throw error;
    if (error instanceof DriveHttpError) {
      if (isReconnectStatus(error)) {
        await markConnectionNeedsReconnect(connection.user_id, connection.id);
        throw new DriveReconnectError();
      }
      if (error.status === 404) {
        throw new Error('The Google Drive backup folder could not be opened. Choose the folder again or use Dokkit Backups.');
      }
    }
    if (error instanceof Error && /\((401|403)\)|needs to be reconnected|insufficientPermissions/i.test(error.message)) {
      await markConnectionNeedsReconnect(connection.user_id, connection.id);
      throw new DriveReconnectError();
    }
    throw error;
  }
}

function appFileBase(date: string, kind: DriveBackupKind): string {
  return `dokkit-docket-${date}${kind === 'auth' ? '-auth-users' : ''}.dump`;
}
