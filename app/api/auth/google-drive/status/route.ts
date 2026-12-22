import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { googleDriveRedirectUri, googleDriveRedirectUriIsPinned } from '@/lib/googleDrive/oauth';
import { describeGoogleDriveConnection } from '@/lib/googleDrive/connectionState';
export async function GET(req: NextRequest) {
 const auth = await verifyUser(req);
 if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
 const redirectUri = googleDriveRedirectUri(req.nextUrl.origin), redirectUriPinned = googleDriveRedirectUriIsPinned();
 // refresh_token is read only to tell whether a stale access token can be refreshed. It is never returned.
 const { data, error } = await supabaseAdmin.from('google_drive_connections').select('id, connected_email, connection_status, scopes, expires_at, updated_at, last_error, refresh_token').eq('user_id', auth.userId).order('updated_at', { ascending: false });
 if (error) return NextResponse.json({ error: 'Could not load Google Drive connection.', redirectUri, redirectUriPinned }, { status: 500 });
 return NextResponse.json({
  connections: (data || []).map(row => {
   const { refresh_token: _refreshToken, ...safe } = row as Record<string, unknown> & { refresh_token?: string | null };
   return {
    ...safe,
    ...describeGoogleDriveConnection(row),
    last_error: row.last_error ? 'Connection needs attention.' : null,
   };
  }),
  redirectUri,
  redirectUriPinned,
 });
}
