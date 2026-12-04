import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const machineAuth = await authenticateClaudeRequest(request, 'jobs:manage');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'jobs');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body: {
    name?: unknown;
    client?: unknown;
    locationText?: unknown;
    lat?: unknown;
    lng?: unknown;
    scheduledDate?: unknown;
    requestId?: unknown;
  } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 200) : '';
  const client = typeof body.client === 'string' ? body.client.trim().slice(0, 200) : '';
  const locationText = typeof body.locationText === 'string' ? body.locationText.trim().slice(0, 500) : '';
  const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) && Math.abs(body.lat) <= 90 ? body.lat : null;
  const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) && Math.abs(body.lng) <= 180 ? body.lng : null;
  const scheduledDate = typeof body.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.scheduledDate)
    ? body.scheduledDate : null;
  if (!name) return NextResponse.json({ error: 'A job name is required.' }, { status: 400 });
  const requestId = typeof body.requestId === 'string' ? body.requestId : null;
  if (machineAuth.ok && (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))) return NextResponse.json({ error: 'A stable UUID requestId is required for Claude job creation.' }, { status: 400 });
  if (machineAuth.ok && requestId) {
    const { data: existing, error: lookupError } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,lat,lng,created_at,scheduled_date').eq('user_id', auth.userId).eq('integration_request_id', requestId).maybeSingle();
    if (lookupError) return NextResponse.json({ error: 'Could not check the existing job request.' }, { status: 503 });
    if (existing) {
      if (existing.name !== name || existing.client !== (client || null) || existing.location_text !== (locationText || null) || existing.lat !== lat || existing.lng !== lng || existing.scheduled_date !== scheduledDate) return NextResponse.json({ error: 'This requestId was already used for different job details.' }, { status: 409 });
      return NextResponse.json({ job: existing, alreadyExisted: true }, { status: 200 });
    }
  }

  const { data, error } = await supabaseAdmin.from('jobs').insert({
    user_id: auth.userId,
    name,
    client: client || null,
    location_text: locationText || null,
    lat,
    lng,
    scheduled_date: scheduledDate,
    integration_request_id: machineAuth.ok ? requestId : null,
  }).select('id,name,client,location_text,lat,lng,created_at,scheduled_date').single();

  if (error?.code === '23505' && machineAuth.ok && requestId) {
    // A concurrent retry may win the unique request-key insert. Read back the
    // winner and apply the same payload check as the sequential retry path.
    const { data: existing, error: retryLookupError } = await supabaseAdmin.from('jobs')
      .select('id,name,client,location_text,lat,lng,created_at,scheduled_date')
      .eq('user_id', auth.userId).eq('integration_request_id', requestId).maybeSingle();
    if (retryLookupError) return NextResponse.json({ error: 'The job request may have been saved, but its result could not be verified.' }, { status: 503 });
    if (existing) {
      if (existing.name !== name || existing.client !== (client || null) || existing.location_text !== (locationText || null) || existing.lat !== lat || existing.lng !== lng || existing.scheduled_date !== scheduledDate) return NextResponse.json({ error: 'This requestId was already used for different job details.' }, { status: 409 });
      return NextResponse.json({ job: existing, alreadyExisted: true }, { status: 200 });
    }
  }
  if (error || !data) {
    console.error('[api/jobs] create failed', error?.message);
    return NextResponse.json({ error: 'Could not create this job.' }, { status: 500 });
  }
  return NextResponse.json({ job: data, alreadyExisted: false }, { status: 201 });
}
