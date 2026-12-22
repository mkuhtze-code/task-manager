import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getGoogleDriveAccessToken } from '@/lib/googleDrive/client';
import { describeGoogleDriveConnection, googleDriveReconnectMessage } from '@/lib/googleDrive/connectionState';

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => ({}));
  const connectionId = typeof body.connectionId === 'string' ? body.connectionId : '';
  if (!connectionId) return NextResponse.json({ error: 'Choose a Google Drive connection.' }, { status: 400 });
  const { data } = await supabaseAdmin.from('google_drive_connections')
    .select('id, connection_status, scopes, expires_at, refresh_token').eq('id', connectionId).eq('user_id', auth.userId).maybeSingle();
  if (!data || data.connection_status !== 'connected') {
    return NextResponse.json({ error: 'Google Drive connection is not active.' }, { status: 409 });
  }
  const state = describeGoogleDriveConnection(data);
  if (!state.healthy) {
    return NextResponse.json({
      error: googleDriveReconnectMessage(state.reconnect_reason) + ' Reconnect Google Drive, then choose the folder again.',
      needsReconnect: true,
      reconnectReason: state.reconnect_reason,
    }, { status: 409 });
  }
  if (!process.env.GOOGLE_DRIVE_PICKER_API_KEY || !process.env.GOOGLE_DRIVE_PROJECT_NUMBER) {
    return NextResponse.json({ error: 'Google Picker is not configured on this deployment.' }, { status: 503 });
  }
  try {
    const accessToken = await getGoogleDriveAccessToken(auth.userId, connectionId);
    return NextResponse.json({
      accessToken,
      apiKey: process.env.GOOGLE_DRIVE_PICKER_API_KEY,
      appId: process.env.GOOGLE_DRIVE_PROJECT_NUMBER,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Google Drive needs to be reconnected.' }, { status: 409 });
  }
}
