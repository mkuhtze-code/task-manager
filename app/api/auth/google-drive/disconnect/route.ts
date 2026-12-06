import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
export async function POST(req: NextRequest) {
 const auth = await verifyUser(req);
 if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
 const { allowed } = await checkRateLimit('user:' + auth.userId + ':google-drive-disconnect');
 if (!allowed) return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
 const { data, error } = await supabaseAdmin.from('google_drive_connections').delete().eq('user_id', auth.userId).select('id');
 if (error) return NextResponse.json({ error: 'Could not disconnect Google Drive.' }, { status: 500 });
 return NextResponse.json({ ok: true, disconnected: data?.length || 0 });
}
