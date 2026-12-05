import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';

function isIanaTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 100 || value !== value.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> | { tripId: string } },
) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:manage');
  const auth = machineAuth.ok
    ? { ok: true as const, userId: machineAuth.userId }
    : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { tripId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(tripId)) {
    return NextResponse.json({ error: 'A valid tripId is required.' }, { status: 400 });
  }

  let body: { timeZone?: unknown; expectedUpdatedAt?: unknown } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (!isIanaTimeZone(body.timeZone)) {
    return NextResponse.json({ error: 'timeZone must be a valid IANA timezone.' }, { status: 400 });
  }
  if (typeof body.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(body.expectedUpdatedAt))) {
    return NextResponse.json({ error: 'A current expectedUpdatedAt value is required.' }, { status: 400 });
  }

  const { data: current, error: readError } = await supabaseAdmin
    .from('trips')
    .select('id,user_id,time_zone,updated_at')
    .eq('id', tripId)
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: 'Trip timezone could not be loaded.' }, { status: 500 });
  if (!current) return NextResponse.json({ error: 'Trip not found in this workspace.' }, { status: 404 });

  if (current.time_zone === body.timeZone) {
    return NextResponse.json({ trip: current, verified: true, alreadyApplied: true });
  }
  if (current.updated_at !== body.expectedUpdatedAt) {
    return NextResponse.json({ error: 'This trip changed since it was read. Refresh before changing its timezone.' }, { status: 409 });
  }

  const { data: saved, error: updateError } = await supabaseAdmin
    .from('trips')
    .update({ time_zone: body.timeZone, updated_at: new Date().toISOString() })
    .eq('id', tripId)
    .eq('user_id', auth.userId)
    .eq('updated_at', body.expectedUpdatedAt)
    .select('id,user_id,time_zone,updated_at')
    .maybeSingle();
  if (updateError) return NextResponse.json({ error: 'Trip timezone could not be saved.' }, { status: 500 });
  if (!saved) return NextResponse.json({ error: 'This trip changed while the timezone was being saved. Refresh and try again.' }, { status: 409 });

  const { data: verified, error: verifyError } = await supabaseAdmin
    .from('trips')
    .select('id,user_id,time_zone,updated_at')
    .eq('id', tripId)
    .eq('user_id', auth.userId)
    .single();
  if (verifyError || !verified || verified.time_zone !== body.timeZone) {
    return NextResponse.json({ error: 'Trip timezone save could not be verified.' }, { status: 500 });
  }

  return NextResponse.json({ trip: verified, verified: true, alreadyApplied: false });
}
