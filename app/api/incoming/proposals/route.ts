import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await supabaseAdmin
    .from('integration_proposals')
    .select('id,source,raw_text,proposals,status,created_at,expires_at,approved_at')
    .eq('user_id', auth.userId)
    .in('status', ['needs_review', 'approved'])
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    console.error('[incoming] queue load failed', error.message);
    return NextResponse.json({ error: 'Could not load incoming work.' }, { status: 500 });
  }

  return NextResponse.json({ proposals: data ?? [] });
}
