import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getGoogleDriveAccessToken } from '@/lib/googleDrive/client';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { describeGoogleDriveConnection, googleDriveReconnectMessage } from '@/lib/googleDrive/connectionState';

export const runtime = 'nodejs';

function jobIdFrom(request: NextRequest): string | null {
  return request.nextUrl.pathname.match(/\/api\/jobs\/([^/]+)\/drive-link\/?$/)?.[1] ?? null;
}

async function ownedJob(jobId: string, userId: string) {
  return supabaseAdmin.from('jobs').select('id').eq('id', jobId).eq('user_id', userId).maybeSingle();
}

export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'jobs');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const jobId = jobIdFrom(request);
  if (!jobId) return NextResponse.json({ error: 'Job ID is required.' }, { status: 400 });
  const { data: job, error: jobError } = await ownedJob(jobId, auth.userId);
  if (jobError || !job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });

  const [links, connections] = await Promise.all([
    supabaseAdmin.from('job_drive_links')
      .select('id,connection_id,drive_folder_id,drive_id,folder_name,link_mode,last_verified_at')
      .eq('job_id', jobId).eq('user_id', auth.userId).order('created_at'),
    supabaseAdmin.from('google_drive_connections')
      .select('id,connected_email,connection_status')
      .eq('user_id', auth.userId).order('created_at'),
  ]);
  if (links.error || connections.error) return NextResponse.json({ error: 'Drive links could not be loaded.' }, { status: 503 });
  return NextResponse.json({ links: links.data ?? [], connections: connections.data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'jobs');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const jobId = jobIdFrom(request);
  if (!jobId) return NextResponse.json({ error: 'Job ID is required.' }, { status: 400 });
  const { data: job } = await ownedJob(jobId, auth.userId);
  if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const connectionId = typeof body.connectionId === 'string' ? body.connectionId : '';
  const folderId = typeof body.folderId === 'string' ? body.folderId : '';
  if (!connectionId || !folderId) return NextResponse.json({ error: 'Select a connected account and Drive folder.' }, { status: 400 });
  const { data: connection } = await supabaseAdmin.from('google_drive_connections')
    .select('id, connection_status, scopes, expires_at, refresh_token').eq('id', connectionId).eq('user_id', auth.userId).maybeSingle();
  if (!connection) return NextResponse.json({ error: 'Connected Google Drive account not found.' }, { status: 404 });
  const connectionState = describeGoogleDriveConnection(connection);
  if (!connectionState.healthy) {
    return NextResponse.json({
      error: googleDriveReconnectMessage(connectionState.reconnect_reason) + ' Reconnect Google Drive, then link the folder again.',
      needsReconnect: true,
      reconnectReason: connectionState.reconnect_reason,
    }, { status: 409 });
  }

  try {
    const token = await getGoogleDriveAccessToken(auth.userId, connectionId);
    const response = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(folderId) +
      '?fields=id,name,mimeType,driveId,webViewLink&supportsAllDrives=true', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return NextResponse.json({ error: 'Google could not verify the selected folder and its access.' }, { status: 422 });
    const folder = await response.json() as { id?: string; name?: string; mimeType?: string; driveId?: string };
    if (folder.mimeType !== 'application/vnd.google-apps.folder' || !folder.id || !folder.name) {
      return NextResponse.json({ error: 'Select a Drive folder, not a file.' }, { status: 422 });
    }
    const { data, error } = await supabaseAdmin.from('job_drive_links').upsert({
      user_id: auth.userId,
      job_id: jobId,
      connection_id: connectionId,
      drive_folder_id: folder.id,
      drive_id: folder.driveId ?? null,
      folder_name: folder.name,
      link_mode: 'existing',
      updated_at: new Date().toISOString(),
      last_verified_at: new Date().toISOString(),
    }, { onConflict: 'user_id,job_id,connection_id' })
      .select('id,connection_id,drive_folder_id,drive_id,folder_name,link_mode,last_verified_at').single();
    if (error || !data) return NextResponse.json({ error: 'The verified folder could not be linked to this Job.' }, { status: 503 });
    return NextResponse.json({ link: data });
  } catch {
    return NextResponse.json({ error: 'Google Drive could not verify the selected folder.' }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'jobs');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const jobId = jobIdFrom(request);
  if (!jobId) return NextResponse.json({ error: 'Job ID is required.' }, { status: 400 });
  const body = await request.json().catch(() => ({}));
  const linkId = typeof body.linkId === 'string' ? body.linkId : '';
  if (!linkId) return NextResponse.json({ error: 'Drive link ID is required.' }, { status: 400 });
  const { error } = await supabaseAdmin.from('job_drive_links').delete()
    .eq('id', linkId).eq('job_id', jobId).eq('user_id', auth.userId);
  if (error) return NextResponse.json({ error: 'The Job Drive link could not be removed.' }, { status: 503 });
  return NextResponse.json({ removed: true, driveFolderRetained: true });
}
