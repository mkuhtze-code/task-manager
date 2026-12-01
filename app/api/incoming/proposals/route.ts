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

  const batches = data ?? [];
  const ids = batches.map((batch) => batch.id);
  const { data: emailRows, error: emailError } = ids.length
    ? await supabaseAdmin.from('inbound_messages')
        .select('proposal_batch_id,from_address,subject,received_at')
        .eq('user_id', auth.userId).in('proposal_batch_id', ids)
    : { data: [], error: null };
  if (emailError) return NextResponse.json({ error: 'Could not load incoming email context.' }, { status: 500 });
  const emailByBatch = new Map((emailRows ?? []).map((row) => [row.proposal_batch_id, row]));
  return NextResponse.json({ proposals: batches.map((batch) => ({ ...batch, email: emailByBatch.get(batch.id) ?? null })) });
}
