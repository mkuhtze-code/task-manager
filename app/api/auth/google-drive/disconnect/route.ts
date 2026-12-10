import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
export async function POST(req: NextRequest) {
 const auth = await verifyUser(req);
 if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
 const { allowed } = await checkRateLimit('user:' + auth.userId + ':google-drive-disconnect');
 if (!allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
 const body = await req.json().catch(() => ({}));
 const connectionId = typeof body.connectionId === 'string' ? body.connectionId : '';
 // Retain connection/root/job-link identities so disconnecting never destroys workspace associations.
 // Only the requested account loses its credentials; other accounts stay connected.
 const revoke = { access_token: null, refresh_token: null, expires_at: null, connection_status: 'needs_reauth', last_error: null, updated_at: new Date().toISOString() };
 const { data, error } = connectionId
  ? await supabaseAdmin.from('google_drive_connections').update(revoke).eq('id', connectionId).eq('user_id', auth.userId).select('id')
  : await supabaseAdmin.from('google_drive_connections').update(revoke).eq('user_id', auth.userId).select('id');
 if (error) return NextResponse.json({ error: 'Could not disconnect Google Drive.' }, { status: 500 });
 if (connectionId && !data?.length) return NextResponse.json({ error: 'Google Drive connection not found.' }, { status: 404 });
 return NextResponse.json({ ok: true, disconnected: data?.length || 0 });
}
