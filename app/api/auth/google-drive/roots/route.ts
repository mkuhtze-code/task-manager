import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getGoogleDriveAccessToken } from '@/lib/googleDrive/client';
import { describeGoogleDriveConnection, googleDriveReconnectMessage } from '@/lib/googleDrive/connectionState';

function routeKeyFrom(name: string): string {
  const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return base || 'drive-root';
}

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => ({}));
  const connectionId = typeof body.connectionId === 'string' ? body.connectionId : '';
  const folderId = typeof body.folderId === 'string' ? body.folderId : '';
  if (!connectionId || !folderId) return NextResponse.json({ error: 'A connection and selected folder are required.' }, { status: 400 });
  const { data: connection } = await supabaseAdmin.from('google_drive_connections')
    .select('id, connection_status, scopes, expires_at, refresh_token').eq('id', connectionId).eq('user_id', auth.userId).maybeSingle();
  if (!connection) return NextResponse.json({ error: 'Google Drive connection not found.' }, { status: 404 });
  const state = describeGoogleDriveConnection(connection);
  if (!state.healthy) {
    return NextResponse.json({
      error: googleDriveReconnectMessage(state.reconnect_reason) + ' Reconnect Google Drive, then choose the folder again.',
      needsReconnect: true,
      reconnectReason: state.reconnect_reason,
    }, { status: 409 });
  }
  try {
    const token = await getGoogleDriveAccessToken(auth.userId, connectionId);
    const response = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(folderId) +
      '?fields=id,name,mimeType,driveId,webViewLink&supportsAllDrives=true', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return NextResponse.json({ error: 'Google could not verify that folder. Check the selected folder permissions and reconnect Google Drive if access is missing.' }, { status: 422 });
    const folder = await response.json() as { id?: string; name?: string; mimeType?: string; driveId?: string };
    if (folder.mimeType !== 'application/vnd.google-apps.folder' || !folder.id || !folder.name) {
      return NextResponse.json({ error: 'Select a Google Drive folder, not a file.' }, { status: 422 });
    }
    const driveId = folder.driveId || null;
    const { data: existing } = await supabaseAdmin.from('drive_roots')
      .select('id, route_key').eq('user_id', auth.userId).eq('connection_id', connectionId).eq('folder_id', folder.id).maybeSingle();
    const { count } = await supabaseAdmin.from('drive_roots')
      .select('id', { count: 'exact', head: true }).eq('user_id', auth.userId);
    let routeKey = existing?.route_key ?? routeKeyFrom(folder.name);
    if (!existing?.route_key) {
      // route_key is unique per user. Add a short suffix on a clash so saving never fails on this column.
      const { data: clash } = await supabaseAdmin.from('drive_roots')
        .select('id').eq('user_id', auth.userId).eq('route_key', routeKey).maybeSingle();
      if (clash) routeKey = routeKey + '-' + Date.now().toString(36).slice(-4);
    }
    const payload: Record<string, unknown> = {
      user_id: auth.userId, connection_id: connectionId, folder_id: folder.id,
      name: folder.name, drive_id: driveId,
      location_kind: driveId ? 'shared_drive' : 'my_drive',
      route_key: routeKey,
      is_active: true, updated_at: new Date().toISOString(),
    };
    if (!existing) payload.is_default = (count ?? 0) === 0;
    const { data, error } = await supabaseAdmin.from('drive_roots').upsert(payload, { onConflict: 'connection_id,folder_id' })
      .select('id,name,folder_id,drive_id,location_kind,route_key,is_default,is_active').single();
    if (error) return NextResponse.json({ error: 'Could not save the selected Drive folder.' }, { status: 500 });
    return NextResponse.json({ root: data });
  } catch (error) {
    if (error instanceof Error && /reconnect/i.test(error.message)) {
      return NextResponse.json({
        error: 'Google Drive needs reconnecting to grant folder access. Reconnect Google Drive, then choose the folder again.',
        needsReconnect: true,
        reconnectReason: 'token_expired',
      }, { status: 409 });
    }
    return NextResponse.json({ error: 'Google Drive could not verify the selected folder.' }, { status: 502 });
  }
}
