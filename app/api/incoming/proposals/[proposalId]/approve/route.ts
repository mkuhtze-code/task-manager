import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
type Context = { params: Promise<{ proposalId: string }> };
type StoredProposal = { proposalId: string; selected?: boolean; status?: string; [key: string]: unknown };

/** Owner-only approval boundary for work arriving through Dokkit Incoming. */
export async function POST(request: NextRequest, context: Context) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { proposalId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(proposalId)) {
    return NextResponse.json({ error: 'Invalid proposal id.' }, { status: 400 });
  }

  let body: { selectedProposalIds?: unknown } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid approval payload.' }, { status: 400 });
  }
  if (!Array.isArray(body.selectedProposalIds) || body.selectedProposalIds.length === 0 ||
      body.selectedProposalIds.some((id) => typeof id !== 'string' || !id.trim())) {
    return NextResponse.json({ error: 'Select at least one proposal to approve.' }, { status: 400 });
  }

  const { data: batch, error: readError } = await supabaseAdmin.from('integration_proposals')
    .select('id,status,expires_at,proposals')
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
  if (batch.status !== 'needs_review' && batch.status !== 'approved') {
    return NextResponse.json({ error: 'This proposal is no longer awaiting review.' }, { status: 409 });
  }
  if (!Array.isArray(batch.proposals)) {
    return NextResponse.json({ error: 'Stored proposal data is invalid.' }, { status: 500 });
  }

  const selectedIds = new Set(body.selectedProposalIds as string[]);
  const knownIds = new Set((batch.proposals as StoredProposal[]).map((proposal) => proposal.proposalId));
  if ([...selectedIds].some((id) => !knownIds.has(id))) {
    return NextResponse.json({ error: 'The selection contains a proposal outside this batch.' }, { status: 400 });
  }

  const proposals = (batch.proposals as StoredProposal[]).map((proposal) => {
    if (proposal.status === 'created' || proposal.status === 'excluded') return { ...proposal, selected: false };
    return { ...proposal, selected: selectedIds.has(proposal.proposalId) };
  });
  const update = batch.status === 'needs_review'
    ? { status: 'approved', approved_at: new Date().toISOString(), proposals }
    : { proposals };

  const { data, error } = await supabaseAdmin.from('integration_proposals')
    .update(update)
    .eq('id', proposalId).eq('user_id', auth.userId).eq('status', batch.status)
    .select('id').maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not approve this proposal.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Proposal state changed. Reload before approving.' }, { status: 409 });
  return NextResponse.json({ approved: true, id: data.id });
}
