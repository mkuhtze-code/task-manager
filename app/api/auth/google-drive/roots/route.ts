import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getGoogleDriveAccessToken } from '@/lib/googleDrive/client';

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => ({}));
  const connectionId = typeof body.connectionId === 'string' ? body.connectionId : '';
  const folderId = typeof body.folderId === 'string' ? body.folderId : '';
  if (!connectionId || !folderId) return NextResponse.json({ error: 'A connection and selected folder are required.' }, { status: 400 });
  const { data: connection } = await supabaseAdmin.from('google_drive_connections')
    .select('id').eq('id', connectionId).eq('user_id', auth.userId).maybeSingle();
  if (!connection) return NextResponse.json({ error: 'Google Drive connection not found.' }, { status: 404 });
  try {
    const token = await getGoogleDriveAccessToken(auth.userId, connectionId);
    const response = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(folderId) +
      '?fields=id,name,mimeType,driveId,webViewLink&supportsAllDrives=true', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return NextResponse.json({ error: 'Google could not verify that folder. Check the selected folder permissions.' }, { status: 422 });
    const folder = await response.json() as { id?: string; name?: string; mimeType?: string; driveId?: string };
    if (folder.mimeType !== 'application/vnd.google-apps.folder' || !folder.id || !folder.name) {
      return NextResponse.json({ error: 'Select a Google Drive folder, not a file.' }, { status: 422 });
    }
    const driveId = folder.driveId || null;
    const { data, error } = await supabaseAdmin.from('drive_roots').upsert({
      user_id: auth.userId, connection_id: connectionId, folder_id: folder.id,
      name: folder.name, drive_id: driveId,
      location_kind: driveId ? 'shared_drive' : 'my_drive',
      is_active: true, updated_at: new Date().toISOString(),
    }, { onConflict: 'connection_id,folder_id' }).select('id,name,folder_id,drive_id,location_kind,route_key,is_default,is_active').single();
    if (error) return NextResponse.json({ error: 'Could not save the selected Drive folder.' }, { status: 500 });
    return NextResponse.json({ root: data });
  } catch {
    return NextResponse.json({ error: 'Google Drive could not verify the selected folder.' }, { status: 502 });
  }
}
