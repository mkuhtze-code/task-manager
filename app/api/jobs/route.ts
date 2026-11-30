import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';

export const runtime = 'nodejs';

type CreateJobBody = {
  name?: unknown;
  client?: unknown;
  locationText?: unknown;
  lat?: unknown;
  lng?: unknown;
  scheduledDate?: unknown;
  origin?: unknown;
};

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'jobs');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body: CreateJobBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 240) : '';
  if (!name) return NextResponse.json({ error: 'Job name is required' }, { status: 400 });
  const client = typeof body.client === 'string' ? body.client.trim().slice(0, 240) : '';
  const locationText = typeof body.locationText === 'string' ? body.locationText.trim().slice(0, 500) : '';
  const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) && Math.abs(body.lat) <= 90 ? body.lat : null;
  const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) && Math.abs(body.lng) <= 180 ? body.lng : null;
  const scheduledDate = typeof body.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.scheduledDate)
    ? body.scheduledDate : null;
  const origin = ['ui', 'email', 'claude', 'agent'].includes(String(body.origin)) ? String(body.origin) : 'ui';

  const { data, error } = await supabaseAdmin.from('jobs').insert({
    user_id: auth.userId,
    name,
    client: client || null,
    location_text: locationText || null,
    lat,
    lng,
    scheduled_date: scheduledDate,
    origin,
  }).select('*').single();
  if (error || !data) {
    console.error('[api/jobs] create failed', error?.message);
    return NextResponse.json({ error: "Couldn't create the job" }, { status: 500 });
  }
  return NextResponse.json({ id: data.id, job: data }, { status: 201 });
}
