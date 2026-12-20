import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { checkRateLimit } from '@/lib/ratelimit';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';

/**
 * Link or unlink one provider calendar event to a Trip. Provider copies stay
 * server-only, so the browser writes through this narrow endpoint.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:calendar-event-trip-link`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });

  const { eventId } = await params;
  if (!/^[0-9a-f-]{8,64}$/i.test(eventId)) {
    return NextResponse.json({ error: 'eventId is invalid.' }, { status: 400 });
  }

  let body: { tripId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (body.tripId !== null && (typeof body.tripId !== 'string' || !body.tripId)) {
    return NextResponse.json({ error: 'tripId must be a trip id or null.' }, { status: 400 });
  }
  const tripId = body.tripId as string | null;

  const { data: existing, error: existingError } = await supabaseAdmin
    .from('calendar_events')
    .select('id')
    .eq('id', eventId)
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (existingError) return NextResponse.json({ error: 'Could not read the event.' }, { status: 503 });
  if (!existing) return NextResponse.json({ error: 'Event not found.' }, { status: 404 });

  if (tripId) {
    const { data: trip, error: tripError } = await supabaseAdmin
      .from('trips')
      .select('id')
      .eq('id', tripId)
      .eq('user_id', auth.userId)
      .maybeSingle();
    if (tripError) return NextResponse.json({ error: 'Could not verify the linked trip.' }, { status: 503 });
    if (!trip) return NextResponse.json({ error: 'tripId does not belong to this workspace.' }, { status: 400 });
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('calendar_events')
    .update({ trip_id: tripId })
    .eq('id', eventId)
    .eq('user_id', auth.userId)
    .select('id, trip_id')
    .maybeSingle();
  if (updateError) return NextResponse.json({ error: 'Could not update the trip link.' }, { status: 503 });
  if (!updated || updated.trip_id !== tripId) {
    return NextResponse.json({ error: 'The trip link could not be verified.' }, { status: 409 });
  }

  return NextResponse.json({ ok: true, verified: true, event: updated });
}
