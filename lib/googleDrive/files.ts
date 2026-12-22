// Thin Google Drive v3 helpers used by the Job Drive routes.
// Every call runs server-side with a user-scoped access token. Dokkit requests
// only the narrow drive.file scope; Picker grants access to the folder the user
// chose, and Job folders are created under that picked root.

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

const DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
const LIST_FIELDS = 'files(id,name,mimeType,modifiedTime,size,webViewLink,iconLink,driveId)';
const LIST_FLAGS = 'supportsAllDrives=true&includeItemsFromAllDrives=true&spaces=drive';

export type DriveItem = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string | null;
  size: string | null;
  webViewLink: string | null;
  iconLink: string | null;
  driveId: string | null;
};

export type DriveFolderInfo = { id: string; name: string; driveId: string | null };

function authHeaders(token: string): HeadersInit {
  return { Authorization: 'Bearer ' + token };
}

function toItem(raw: Record<string, unknown> | null | undefined): DriveItem | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  return {
    id: raw.id,
    name: raw.name,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : '',
    modifiedTime: typeof raw.modifiedTime === 'string' ? raw.modifiedTime : null,
    size: typeof raw.size === 'string' ? raw.size : null,
    webViewLink: typeof raw.webViewLink === 'string' ? raw.webViewLink : null,
    iconLink: typeof raw.iconLink === 'string' ? raw.iconLink : null,
    driveId: typeof raw.driveId === 'string' ? raw.driveId : null,
  };
}

/** Returns the folder metadata, or null when the token cannot read the item. */
export async function getDriveFolder(token: string, folderId: string): Promise<DriveItem | null> {
  const response = await fetch(
    DRIVE_FILES_ENDPOINT + '/' + encodeURIComponent(folderId) +
      '?fields=id,name,mimeType,modifiedTime,webViewLink,driveId&supportsAllDrives=true',
    { headers: authHeaders(token), cache: 'no-store', signal: AbortSignal.timeout(12000) },
  );
  if (!response.ok) return null;
  return toItem(await response.json().catch(() => null) as Record<string, unknown> | null);
}

/** Lists direct children, folders first, with a hard page limit. */
export async function listDriveChildren(token: string, folderId: string, pageSize = 100): Promise<DriveItem[]> {
  const query = "'" + folderId.replace(/'/g, "\\'") + "' in parents and trashed = false";
  const url = DRIVE_FILES_ENDPOINT +
    '?q=' + encodeURIComponent(query) +
    '&fields=' + encodeURIComponent(LIST_FIELDS) +
    '&orderBy=' + encodeURIComponent('folder,name') +
    '&pageSize=' + String(Math.min(Math.max(pageSize, 1), 200)) +
    '&' + LIST_FLAGS;
  const response = await fetch(url, { headers: authHeaders(token), cache: 'no-store', signal: AbortSignal.timeout(12000) });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('Google Drive folder listing failed (' + response.status + ') ' + detail.slice(0, 180));
  }
  const payload = await response.json().catch(() => ({})) as { files?: Record<string, unknown>[] };
  return (payload.files ?? []).map(toItem).filter((item): item is DriveItem => item !== null);
}

/** Finds one direct child folder with the exact name, or null. */
export async function findDriveChildFolder(token: string, parentId: string, name: string): Promise<DriveItem | null> {
  const children = await listDriveChildren(token, parentId, 200);
  return children.find((item) => item.mimeType === DRIVE_FOLDER_MIME && item.name === name) ?? null;
}

export async function createDriveFolder(token: string, parentId: string, name: string): Promise<DriveFolderInfo> {
  const response = await fetch(DRIVE_FILES_ENDPOINT + '?supportsAllDrives=true&fields=id,name,driveId', {
    method: 'POST',
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: DRIVE_FOLDER_MIME, parents: [parentId] }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('Google Drive folder creation failed (' + response.status + ') ' + detail.slice(0, 180));
  }
  const created = await response.json().catch(() => null) as { id?: string; name?: string; driveId?: string } | null;
  if (!created?.id) throw new Error('Google Drive did not return the created folder');
  return { id: created.id, name: created.name ?? name, driveId: created.driveId ?? null };
}

/**
 * Reuses a child folder with the same name, or creates it.
 * Reuse keeps provisioning repeatable without duplicating folders.
 */
export async function ensureDriveFolder(token: string, parentId: string, name: string): Promise<{ folder: DriveFolderInfo; created: boolean }> {
  const existing = await findDriveChildFolder(token, parentId, name);
  if (existing) return { folder: { id: existing.id, name: existing.name, driveId: existing.driveId }, created: false };
  return { folder: await createDriveFolder(token, parentId, name), created: true };
}
