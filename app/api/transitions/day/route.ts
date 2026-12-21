import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';
import { calendarDateOffset, localDateStrInTimeZone } from '@/lib/travelContext';
import { listTravelDisruptions } from '@/lib/travel/travelDisruptionOperations';

export const runtime = 'nodejs';

function validDay(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function dateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}
function zonedBoundary(day: string, time: string, timeZone: string): Date {
  const target = new Date(day + 'T' + time + ':00.000Z');
  let guess = target.getTime();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const p = dateParts(new Date(guess), timeZone);
    const represented = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    guess += target.getTime() - represented;
  }
  return new Date(guess);
}

/** Authenticated read-only transition projection for Jobs and Meetings. */
export async function GET(request: Request) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const url = new URL(request.url);
  const requestedDay = url.searchParams.get('date');
  if (requestedDay !== null && !validDay(requestedDay)) {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD.' }, { status: 400 });
  }
  const requestedTimeZone = url.searchParams.get('timeZone');
  if (requestedTimeZone !== null && requestedTimeZone !== '') {
    try { new Intl.DateTimeFormat('en', { timeZone: requestedTimeZone }); }
    catch { return NextResponse.json({ error: 'timeZone must be a valid IANA time zone.' }, { status: 400 }); }
  }
  const { data: settings, error: settingsError } = await supabaseAdmin
    .from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
  if (settingsError) return NextResponse.json({ error: 'Could not read workspace settings.' }, { status: 503 });
  const timeZone = (requestedTimeZone && requestedTimeZone !== '' ? requestedTimeZone : null) || settings?.timezone || 'Pacific/Auckland';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch {
    return NextResponse.json({ error: 'Workspace timezone is invalid.' }, { status: 500 });
  }
  const today = localDateStrInTimeZone(new Date(), timeZone);
  const day = requestedDay ?? today;
  const dayStart = zonedBoundary(day, '00:00', timeZone);
  const dayEnd = zonedBoundary(calendarDateOffset(day, 1), '00:00', timeZone);

  const [taskResult, meetingResult, eventResult, jobResult] = await Promise.all([
    supabaseAdmin.from('tasks')
      .select('id,text,status,estimate_mins,logged_mins,surface_date,due_date,intended_time,time_role,job_id,location_text')
      .eq('user_id', auth.userId).neq('status', 'done')
      .or('surface_date.is.null,surface_date.lte.' + day),
    supabaseAdmin.from('meetings')
      .select('id,text,duration_mins,start_time,source,status,job_id,location_text')
      .eq('user_id', auth.userId)
      .or('start_time.is.null,and(start_time.gte.' + dayStart.toISOString() + ',start_time.lt.' + dayEnd.toISOString() + ')'),
    supabaseAdmin.from('calendar_events')
      .select('id,title,start_at,end_at,all_day,location,status')
      .eq('user_id', auth.userId).neq('status', 'cancelled')
      .lt('start_at', dayEnd.toISOString()).gt('end_at', dayStart.toISOString()),
    supabaseAdmin.from('jobs').select('id,name,location_text,scheduled_date').eq('user_id', auth.userId),
  ]);
  const failed = [taskResult, meetingResult, eventResult, jobResult].find((result) => result.error);
  if (failed?.error) {
    console.error('[surface-transitions] ledger read failed', failed.error.message);
    return NextResponse.json({ error: 'Could not read the day commitments.' }, { status: 503 });
  }
  const jobs = (jobResult.data ?? []).map((job) => ({
    id: job.id, name: job.name, location: job.location_text ?? null, scheduledDate: job.scheduled_date ?? null,
  }));
  const jobsById = new Map(jobs.map((job) => [job.id, job]));
  const openWork = (taskResult.data ?? []).map((task) => {
    const surfaceDate = task.surface_date?.slice(0, 10) ?? null;
    const dueDate = task.due_date?.slice(0, 10) ?? null;
    const carried = Boolean(surfaceDate && surfaceDate < day);
    const intendedTime = carried || task.time_role === 'deadline' || Boolean(dueDate && dueDate < day)
      ? null : task.intended_time ?? null;
    const job = task.job_id ? jobsById.get(task.job_id) : undefined;
    return {
      id: task.id, title: task.text, status: task.status, intendedTime,
      timeRole: task.time_role ?? null, surfaceDate, dueDate, isCarriedForward: carried,
      placementState: task.time_role === 'conditional' ? 'waiting' : intendedTime ? 'timed' : 'unscheduled',
      remainingEstimateMins: Math.max(0, Number(task.estimate_mins || 0) - Number(task.logged_mins || 0)),
      durationKnown: Number(task.estimate_mins || 0) > 0,
      job: job ? { id: job.id, name: job.name, location: job.location } : null,
      place: task.location_text ?? null,
    };
  });
  const commitments = [
    ...(meetingResult.data ?? [])
      .filter((meeting) => meeting.source !== 'outlook' && meeting.start_time &&
        !['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled'))
      .map((meeting) => ({
        id: meeting.id, type: 'meeting', title: meeting.text, startAt: meeting.start_time!,
        endAt: new Date(new Date(meeting.start_time!).getTime() + Math.max(0, Number(meeting.duration_mins || 0)) * 60000).toISOString(),
        allDay: false, jobId: meeting.job_id ?? null, place: meeting.location_text ?? null,
      })),
    ...(eventResult.data ?? []).map((event) => ({
      id: event.id, type: 'calendar', title: event.title, startAt: event.start_at, endAt: event.end_at,
      allDay: event.all_day, jobId: null, place: event.location ?? null,
    })),
  ];

  let travel: Parameters<typeof assessWorkspaceDayTransitions>[0]['travel'] = null;
  const { data: trips, error: tripError } = await supabaseAdmin.from('trips')
    .select('id,name,time_zone,start_date,end_date').eq('user_id', auth.userId)
    .lte('start_date', calendarDateOffset(day, 2)).gte('end_date', calendarDateOffset(day, -2))
    .order('start_date', { ascending: false }).limit(10);
  if (tripError) return NextResponse.json({ error: 'Could not read Travel context.' }, { status: 503 });
  const matchingTrip = (trips ?? []).map((candidate) => {
    const zone = candidate.time_zone || 'UTC';
    return { ...candidate, resolvedZone: zone, localDate: day === today ? localDateStrInTimeZone(new Date(), zone) : day };
  }).find((candidate) => candidate.localDate === day &&
    candidate.localDate >= candidate.start_date && candidate.localDate <= candidate.end_date);
  if (matchingTrip) {
    const { data: tripDay, error: tripDayError } = await supabaseAdmin.from('trip_days')
      .select('id,date,drive_from_base_mins').eq('trip_id', matchingTrip.id).eq('date', day).maybeSingle();
    if (tripDayError) return NextResponse.json({ error: 'Could not read the Travel day.' }, { status: 503 });
    if (tripDay) {
      const { data: stops, error: stopsError } = await supabaseAdmin.from('activities')
        .select('id,text,status,presence,estimate_mins,time_type,fixed_time,drive_mins_to_next,order_index,location_text,job_id')
        .eq('trip_day_id', tripDay.id).eq('user_id', auth.userId).order('order_index', { ascending: true });
      if (stopsError) return NextResponse.json({ error: 'Could not read Travel stops.' }, { status: 503 });
      let disruptionSignals: NonNullable<Parameters<typeof assessWorkspaceDayTransitions>[0]['travel']>['disruptions'] = [];
      try {
        const disruptionResult = await listTravelDisruptions(auth.userId, { tripId: matchingTrip.id, limit: 100 });
        const stopIds = new Set((stops ?? []).map((stop) => stop.id));
        disruptionSignals = disruptionResult.disruptions
          .filter((item) => item.status === 'open' || item.status === 'acknowledged')
          .filter((item) => {
            const impact = item.impact_snapshot as { nextFixedActivityId?: string | null } | null;
            return item.trip_day_id === tripDay.id || (item.activity_id && stopIds.has(item.activity_id)) ||
              (impact?.nextFixedActivityId && stopIds.has(impact.nextFixedActivityId));
          })
          .map((item) => ({
            id: item.id, tripId: item.trip_id, tripName: matchingTrip.name ?? null,
            tripDayId: item.trip_day_id ?? null, activityId: item.activity_id ?? null,
            title: item.title, kind: item.kind, status: item.status as 'open' | 'acknowledged',
            evidenceStatus: item.evidence_status, observedAt: item.observed_at,
            impact: item.impact_snapshot as unknown as import('@/lib/travel/travelDisruptionImpact').TravelDisruptionImpact,
          }));
      } catch (error) {
        console.error('[surface-transitions] disruption assessment failed', error);
        return NextResponse.json({ error: 'Could not assess Travel disruptions.' }, { status: 503 });
      }
      travel = {
        present: true,
        disruptions: disruptionSignals,
        trip: { id: matchingTrip.id, name: matchingTrip.name, timeZone: matchingTrip.resolvedZone, localDate: day },
        day: { id: tripDay.id, date: tripDay.date, baseDriveMins: tripDay.drive_from_base_mins ?? null },
        stops: (stops ?? []).map((stop) => {
          const job = stop.job_id ? jobsById.get(stop.job_id) : undefined;
          return {
            id: stop.id, title: stop.text, status: stop.status, presence: stop.presence,
            estimateMins: stop.estimate_mins, timeType: stop.time_type, fixedTime: stop.fixed_time,
            driveMinsToNext: stop.drive_mins_to_next, orderIndex: stop.order_index,
            location: stop.location_text,
            job: job ? { id: job.id, name: job.name, location: job.location } : null,
          };
        }),
      };
    }
  }
  const assessment = assessWorkspaceDayTransitions({ day, timeZone, openWork, commitments, jobs, travel, disruptions: travel?.disruptions ?? [] });
  return NextResponse.json({
    schemaVersion: 1, authority: 'read_only', generatedAt: new Date().toISOString(), assessment,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
