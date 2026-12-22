import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';

function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/**
 * Save one captured trip stop into the existing itinerary activities table.
 * If no trip covers the stated day, create a one-day work trip so the stop is
 * not dropped. Retries use the activity id as an idempotency key.
 */
export async function POST(request: NextRequest) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:manage');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }

  const requestId = typeof body.requestId === 'string' ? body.requestId : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return NextResponse.json({ error: 'A valid UUID requestId is required.' }, { status: 400 });
  }
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 500) : '';
  if (!text) return NextResponse.json({ error: 'A trip stop title is required.' }, { status: 400 });
  if (!validDate(body.date)) return NextResponse.json({ error: 'A valid trip stop date is required.' }, { status: 400 });
  const date = body.date;
  const origin = typeof body.origin === 'string' && body.origin.trim() ? body.origin.trim() : null;
  const destination = typeof body.destination === 'string' && body.destination.trim() ? body.destination.trim() : null;
  const locationText = origin ?? destination;
  const jobId = typeof body.jobId === 'string' && body.jobId.trim() ? body.jobId.trim() : null;
  const estimateMins = typeof body.estimateMins === 'number' && Number.isFinite(body.estimateMins) && body.estimateMins > 0
    ? Math.min(1440, Math.round(body.estimateMins))
    : 0;
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 1000) : null;

  const { data: existing, error: existingError } = await supabaseAdmin
    .from('activities').select('id').eq('id', requestId).eq('user_id', auth.userId).maybeSingle();
  if (existingError) return NextResponse.json({ error: 'Could not check the existing trip stop.' }, { status: 503 });
  if (existing?.id) return NextResponse.json({ id: existing.id, alreadyExisted: true }, { status: 200 });

  let tripDayId: string | null = null;
  const { data: trips, error: tripError } = await supabaseAdmin
    .from('trips').select('id').eq('user_id', auth.userId).lte('start_date', date).gte('end_date', date).limit(5);
  if (tripError) return NextResponse.json({ error: 'Could not read trips for this day.' }, { status: 503 });
  const tripIds = (trips ?? []).map((trip) => trip.id);
  if (tripIds.length) {
    const { data: days } = await supabaseAdmin.from('trip_days').select('id').in('trip_id', tripIds).eq('date', date).limit(1);
    if (days?.[0]?.id) tripDayId = String(days[0].id);
  }

  if (!tripDayId) {
    const { data: trip, error: createError } = await supabaseAdmin.rpc('create_trip_with_days', {
      p_user_id: auth.userId,
      p_request_id: requestId,
      p_name: 'Captured day',
      p_start_date: date,
      p_end_date: date,
      p_intent: 'work',
    });
    if (createError || !trip) return NextResponse.json({ error: 'Could not create a trip day for this stop.' }, { status: 500 });
    const tripId = typeof (trip as { id?: unknown }).id === 'string' ? (trip as { id: string }).id : null;
    if (!tripId) return NextResponse.json({ error: 'The new trip day did not return a trip id.' }, { status: 500 });
    const { data: day, error: newDayError } = await supabaseAdmin
      .from('trip_days').select('id').eq('trip_id', tripId).eq('date', date).maybeSingle();
    if (newDayError || !day?.id) return NextResponse.json({ error: 'Could not read the new trip day.' }, { status: 500 });
    tripDayId = String(day.id);
  }

  const { data: last } = await supabaseAdmin
    .from('activities').select('order_index').eq('trip_day_id', tripDayId).order('order_index', { ascending: false }).limit(1).maybeSingle();
  const orderIndex = Number(last?.order_index ?? -1) + 1;
  const rowText = note ? `${text} — ${note}` : text;

  const { data, error } = await supabaseAdmin.from('activities').insert({
    id: requestId,
    trip_day_id: tripDayId,
    user_id: auth.userId,
    text: rowText,
    activity_type: 'stop',
    stop_kind: jobId ? 'work' : 'other',
    presence: 'duration',
    estimate_mins: estimateMins,
    location_text: locationText,
    job_id: jobId,
    order_index: orderIndex,
    status: 'pending',
    time_type: 'flexible',
  }).select('id').single();
  if (error || !data?.id) {
    if (error?.code === '23505') return NextResponse.json({ id: requestId, alreadyExisted: true }, { status: 200 });
    console.error('[api/trip-stops] insert failed', error?.message);
    return NextResponse.json({ error: 'Could not save this trip stop.' }, { status: 500 });
  }
  return NextResponse.json({ id: data.id, tripDayId }, { status: 201 });
}
