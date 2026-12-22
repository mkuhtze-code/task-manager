import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getGoogleDriveAccessToken } from '@/lib/googleDrive/client';
import { getDriveFolder, listDriveChildren, DRIVE_FOLDER_MIME } from '@/lib/googleDrive/files';
import { describeGoogleDriveConnection, googleDriveReconnectMessage } from '@/lib/googleDrive/connectionState';

export const runtime = 'nodejs';

/**
 * Reads one live Drive folder for the authenticated user.
 * Accepts either a configured root (rootId) or an already verified folder
 * (folderId) so the Jobs portfolio and Job workspace share one read path.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { allowed } = await checkRateLimit('user:' + auth.userId + ':google-drive-browse');
  if (!allowed) return NextResponse.json({ error: 'Too many Drive requests, try again shortly.' }, { status: 429 });

  const body = await req.json().catch(() => ({}));
  const rootId = typeof body.rootId === 'string' ? body.rootId : '';
  const folderId = typeof body.folderId === 'string' ? body.folderId : '';
  let connectionId = typeof body.connectionId === 'string' ? body.connectionId : '';

  if (!rootId && !folderId) return NextResponse.json({ error: 'Choose a Drive root to browse.' }, { status: 400 });

  let targetFolderId = folderId;
  if (rootId) {
    const { data: root } = await supabaseAdmin.from('drive_roots')
      .select('id, name, folder_id, connection_id, is_active')
      .eq('id', rootId).eq('user_id', auth.userId).maybeSingle();
    if (!root) return NextResponse.json({ error: 'Drive root not found.' }, { status: 404 });
    if (!root.is_active) return NextResponse.json({ error: 'This Drive root is not active.' }, { status: 409 });
    targetFolderId = root.folder_id;
    if (!connectionId) connectionId = root.connection_id;
  }
  if (!connectionId) return NextResponse.json({ error: 'A Google Drive connection is required.' }, { status: 400 });

  const { data: connection } = await supabaseAdmin.from('google_drive_connections')
    .select('id, connection_status, scopes, expires_at, refresh_token').eq('id', connectionId).eq('user_id', auth.userId).maybeSingle();
  if (!connection) return NextResponse.json({ error: 'Google Drive connection not found.' }, { status: 404 });
  const connectionState = describeGoogleDriveConnection(connection);
  if (!connectionState.healthy) {
    return NextResponse.json({
      error: connectionState.reconnect_reason === 'missing_drive_scope'
        ? 'Google Drive needs reconnecting to grant folder access. Reconnect Google Drive, then open this root again.'
        : googleDriveReconnectMessage(connectionState.reconnect_reason) + ' Reconnect Google Drive, then open this root again.',
      needsReconnect: true,
      reconnectReason: connectionState.reconnect_reason,
    }, { status: 409 });
  }

  try {
    const token = await getGoogleDriveAccessToken(auth.userId, connectionId);
    const folder = await getDriveFolder(token, targetFolderId);
    if (!folder) return NextResponse.json({ error: 'Google could not read that folder. Check that the account still has access.' }, { status: 422 });
    if (folder.mimeType !== DRIVE_FOLDER_MIME) return NextResponse.json({ error: 'Only Drive folders can be browsed.' }, { status: 422 });
    const items = await listDriveChildren(token, folder.id);
    return NextResponse.json({
      folder: { id: folder.id, name: folder.name, driveId: folder.driveId },
      items,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error && /reconnect/i.test(error.message)
        ? 'Google Drive needs to be reconnected.'
        : 'Google Drive could not be read right now.',
    }, { status: 502 });
  }
}
