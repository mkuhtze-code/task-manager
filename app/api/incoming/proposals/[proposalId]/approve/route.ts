import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
type Context = { params: { proposalId: string } };

/** Owner-only approval boundary for work arriving through Dokkit Incoming. */
export async function POST(request: NextRequest, context: Context) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { proposalId } = context.params;
  if (!/^[0-9a-f-]{36}$/i.test(proposalId)) {
    return NextResponse.json({ error: 'Invalid proposal id.' }, { status: 400 });
  }

  const { data: batch, error: readError } = await supabaseAdmin.from('integration_proposals')
    .select('id,status,expires_at')
    .eq('id', proposalId)
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: 'Could not verify this incoming proposal.' }, { status: 500 });
  if (!batch) return NextResponse.json({ error: 'Proposal not found in this workspace.' }, { status: 404 });

  if (new Date(batch.expires_at).getTime() <= Date.now()) {
    await supabaseAdmin.from('integration_proposals').update({ status: 'expired' })
      .eq('id', proposalId).eq('user_id', auth.userId);
    return NextResponse.json({ error: 'This proposal expired. Ask the source to send it again.' }, { status: 410 });
  }
  if (batch.status === 'approved') return NextResponse.json({ approved: true, id: batch.id });
  if (batch.status !== 'needs_review') {
    return NextResponse.json({ error: 'This proposal is no longer awaiting review.' }, { status: 409 });
  }

  const { data, error } = await supabaseAdmin.from('integration_proposals')
    .update({ status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', proposalId).eq('user_id', auth.userId).eq('status', 'needs_review')
    .select('id').maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not approve this proposal.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Proposal state changed. Reload before approving.' }, { status: 409 });
  return NextResponse.json({ approved: true, id: data.id });
}
