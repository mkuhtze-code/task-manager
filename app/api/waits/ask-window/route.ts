import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Record that the one quiet ask-window suggestion was seen or confirmed.
 * This only updates the receipt on the existing wait row. It never sends,
 * creates or closes anything.
 */
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const waitId = typeof body.waitId === 'string' ? body.waitId : '';
  if (!UUID.test(waitId)) return NextResponse.json({ error: 'Wait not found.' }, { status: 404 });
  const action = body.action;
  if (action !== 'seen' && action !== 'confirm') {
    return NextResponse.json({ error: 'action must be seen or confirm.' }, { status: 400 });
  }

  const { data: row, error } = await supabaseAdmin
    .from('waiting_items')
    .select('id,since_date,resolved_at,closed_at')
    .eq('id', waitId)
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not read this wait.' }, { status: 503 });
  if (!row) return NextResponse.json({ error: 'Wait not found.' }, { status: 404 });
  if (row.resolved_at || row.closed_at) return NextResponse.json({ error: 'This wait is already closed.' }, { status: 409 });
  if (row.since_date) return NextResponse.json({ error: 'This ask has already gone out.' }, { status: 409 });

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    ask_window_seen_at: nowIso,
    updated_at: nowIso,
  };
  if (action === 'confirm') patch.ask_window_confirmed_at = nowIso;

  const { error: saveError } = await supabaseAdmin
    .from('waiting_items')
    .update(patch)
    .eq('id', waitId)
    .eq('user_id', auth.userId);
  if (saveError) return NextResponse.json({ error: 'Could not save this ask window.' }, { status: 503 });
  return NextResponse.json({ ok: true, waitId, confirmed: action === 'confirm', sent: false });
}
