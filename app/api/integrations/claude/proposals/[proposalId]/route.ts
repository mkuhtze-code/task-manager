import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
type Context = { params: Promise<{ proposalId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { proposalId } = await context.params;
  const { data, error } = await supabaseAdmin.from('integration_proposals')
    .select('id,raw_text,proposals,status,created_at,expires_at,approved_at,committed_at,source')
    .eq('id', proposalId).eq('user_id', auth.userId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not load this proposal.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Proposal not found in this workspace.' }, { status: 404 });
  return NextResponse.json({ proposal: data });
}
