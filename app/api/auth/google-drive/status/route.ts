import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { googleDriveRedirectUri, googleDriveRedirectUriIsPinned } from '@/lib/googleDrive/oauth';
export async function GET(req: NextRequest) {
 const auth = await verifyUser(req);
 if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
 const redirectUri = googleDriveRedirectUri(req.nextUrl.origin), redirectUriPinned = googleDriveRedirectUriIsPinned();
  // Public by design: the client ID is sent in the Google URL. Shown so the user
  // can confirm which OAuth client the deployment uses.
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
 const { data, error } = await supabaseAdmin.from('google_drive_connections').select('id, connected_email, connection_status, scopes, expires_at, updated_at, last_error').eq('user_id', auth.userId).order('updated_at', { ascending: false });
 if (error) return NextResponse.json({ error: 'Could not load Google Drive connection.', redirectUri, redirectUriPinned, clientId }, { status: 500 });
 return NextResponse.json({ connections: (data || []).map(row => ({ ...row, last_error: row.last_error ? 'Connection needs attention.' : null })), redirectUri, redirectUriPinned, clientId });
}
