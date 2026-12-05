import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { clockInTimeZone, zonedWallTimeToIso } from '@/lib/travel/travelTime';
import { parseTravelClock } from '@/lib/travel/travelFeasibility';
import { previewTravelDayChange, type TravelImpactSnapshot } from '@/lib/transitions/travelDayImpactPreview';

export const runtime = 'nodejs';

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
}
function nextDate(day: string) {
  const date = new Date(day + 'T12:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export async function POST(request: Request) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:read');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A preview request object is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (Object.keys(body).some((key) => !['change'].includes(key)) || !body.change || typeof body.change !== 'object' || Array.isArray(body.change)) {
    return NextResponse.json({ error: 'A supported Travel change is required.' }, { status: 400 });
  }
  const change = body.change as Record<string, unknown>;
  const operation = change.operation;
  const ids = operation === 'move' ? [change.sourceTripDayId, change.targetTripDayId] :
    [change.targetTripDayId];
  if (!['create','update','move'].includes(String(operation)) || ids.some((id) => !validId(id)) ||
      Object.keys(change).some((key) => !['operation','targetTripDayId','sourceTripDayId','activityId','proposalId','title','fixedTime','durationMins','place','orderIndex','driveMinsToNext'].includes(key))) {
    return NextResponse.json({ error: 'Only valid Travel stop create, update and cross-day move previews are supported.' }, { status: 400 });
  }
  if (operation === 'create' && (typeof change.proposalId !== 'string' || !change.proposalId.trim() || typeof change.title !== 'string' || !change.title.trim() || typeof change.fixedTime !== 'string')) {
    return NextResponse.json({ error: 'A fixed Travel stop create requires proposalId, title and Trip-local fixedTime.' }, { status: 400 });
  }
  if ((operation === 'update' || operation === 'move') && !validId(change.activityId)) return NextResponse.json({ error: 'A valid activityId is required.' }, { status: 400 });
  if (operation === 'update' && change.fixedTime !== undefined && change.fixedTime !== null && (typeof change.fixedTime !== 'string' || !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(change.fixedTime))) {
    return NextResponse.json({ error: 'fixedTime must be a Trip-local HH:mm value or null.' }, { status: 400 });
  }
  if (change.place !== undefined && change.place !== null && (typeof change.place !== 'string' || change.place.length > 500)) return NextResponse.json({ error: 'place must be a string of at most 500 characters, null, or omitted.' }, { status: 400 });
  if (change.title !== undefined && (typeof change.title !== 'string' || change.title.length > 500)) return NextResponse.json({ error: 'title must be a string of at most 500 characters.' }, { status: 400 });
  if (change.orderIndex !== undefined && (!Number.isInteger(change.orderIndex) || Number(change.orderIndex) < 0 || Number(change.orderIndex) > 10000)) return NextResponse.json({ error: 'orderIndex must be an integer from 0 to 10000.' }, { status: 400 });
  if (change.driveMinsToNext !== undefined && change.driveMinsToNext !== null && (!Number.isInteger(change.driveMinsToNext) || Number(change.driveMinsToNext) < 0 || Number(change.driveMinsToNext) > 1440)) return NextResponse.json({ error: 'driveMinsToNext must be null or an integer from 0 to 1440.' }, { status: 400 });
  if (change.durationMins !== undefined && change.durationMins !== null && (!Number.isInteger(change.durationMins) || Number(change.durationMins) < 0 || Number(change.durationMins) > 1440)) {
    return NextResponse.json({ error: 'durationMins must be null or an integer from 0 to 1440.' }, { status: 400 });
  }

  const { data: days, error: daysError } = await supabaseAdmin.from('trip_days')
    .select('id,trip_id,date,day_start,day_end,drive_from_base_mins')
    .in('id', [...new Set(ids as string[])]);
  if (daysError) return NextResponse.json({ error: 'Could not read the Trip days.' }, { status: 503 });
  if (!days || days.length !== new Set(ids).size) return NextResponse.json({ error: 'One or more Trip days could not be found.' }, { status: 404 });
  const tripId = days[0].trip_id;
  if (days.some((day) => day.trip_id !== tripId)) return NextResponse.json({ error: 'Cross-trip moves are not supported by this preview.' }, { status: 400 });
  const { data: trip, error: tripError } = await supabaseAdmin.from('trips')
    .select('id,time_zone').eq('id', tripId).eq('user_id', auth.userId).maybeSingle();
  if (tripError) return NextResponse.json({ error: 'Could not read the owning Trip.' }, { status: 503 });
  if (!trip) return NextResponse.json({ error: 'The Trip does not belong to this workspace.' }, { status: 404 });
  const timeZone = trip.time_zone || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch {
    return NextResponse.json({ error: 'The saved Trip timezone is invalid.' }, { status: 500 });
  }

  const snapshots: TravelImpactSnapshot[] = [];
  for (const day of days) {
    const start = zonedWallTimeToIso(day.date, '00:00', timeZone);
    const end = zonedWallTimeToIso(nextDate(day.date), '00:00', timeZone);
    const [stopResult, meetingResult, jobResult] = await Promise.all([
      supabaseAdmin.from('activities')
        .select('id,text,location_text,fixed_time,time_type,estimate_mins,drive_mins_to_next,order_index,status')
        .eq('trip_day_id', day.id).eq('user_id', auth.userId).neq('status', 'done').order('order_index', { ascending: true }),
      supabaseAdmin.from('meetings')
        .select('id,start_time,duration_mins,status,source')
        .eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end)
        .not('start_time', 'is', null),
      supabaseAdmin.from('jobs').select('id,name,scheduled_date')
        .eq('user_id', auth.userId).eq('scheduled_date', day.date),
    ]);
    const failed = [stopResult, meetingResult, jobResult].find((result) => result.error);
    if (failed?.error) return NextResponse.json({ error: 'Could not load the full Trip-day context.' }, { status: 503 });
    const stops = (stopResult.data ?? []).map((stop) => ({
      id: stop.id,
      title: stop.text,
      place: stop.location_text ?? null,
      fixedTime: stop.time_type === 'fixed' ? stop.fixed_time : null,
      durationMins: Math.max(0, Number(stop.estimate_mins ?? 0)),
      driveMinsToNext: typeof stop.drive_mins_to_next === 'number' && Number.isFinite(stop.drive_mins_to_next) && stop.drive_mins_to_next >= 0 ? stop.drive_mins_to_next : null,
      sourceOrderIndex: stop.order_index,
    }));
    const meetings = (meetingResult.data ?? [])
      .filter((meeting) => meeting.source !== 'outlook' && !['cancelled','completed','no_show'].includes(meeting.status ?? 'scheduled'))
      .map((meeting) => ({
        id: meeting.id,
        startAt: meeting.start_time,
        startTimeLocal: clockInTimeZone(meeting.start_time, timeZone),
        durationMins: Math.max(0, Number(meeting.duration_mins ?? 45)),
      }));
    snapshots.push({
      tripDayId: day.id,
      date: day.date,
      timeZone,
      dayStartMins: parseTravelClock(day.day_start) ?? 0,
      dayEndMins: parseTravelClock(day.day_end) ?? 1440,
      baseDriveMins: typeof day.drive_from_base_mins === 'number' && Number.isFinite(day.drive_from_base_mins) && day.drive_from_base_mins >= 0 ? day.drive_from_base_mins : null,
      stops,
      meetings,
      dateOnlyJobs: (jobResult.data ?? []).map((job) => ({ id: job.id, name: job.name, scheduledDate: job.scheduled_date })),
    });
  }
  try {
    const preview = previewTravelDayChange(snapshots, change as never);
    return NextResponse.json(preview, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The Travel change could not be assessed.' }, { status: 400 });
  }
}
