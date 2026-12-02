import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { deriveTodayCapacity, isTaskDemandForDay } from '@/lib/today/dayCapacity';
import { DAY_SEGMENTS, inferredDayPartMinute, taskMinute } from '@/lib/today/dayObject';
import { deriveDayTravelProjection } from '@/lib/today/dayTravelProjection';
import { resolveTodayTravelWindow } from '@/lib/today/travelRegime';

export const runtime = 'nodejs';

type DayTravelStop = Parameters<typeof deriveDayTravelProjection>[0]['stops'][number] & {
  activity_type?: string | null;
  location_text?: string | null;
};

function dateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}

/** Convert a workspace wall-clock boundary to an actual UTC instant, including DST. */
function zonedBoundary(day: string, time: string, timeZone: string): Date {
  const target = new Date(day + 'T' + time + ':00Z');
  let guess = target.getTime();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const p = dateParts(new Date(guess), timeZone);
    const represented = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    guess += target.getTime() - represented;
  }
  return new Date(guess);
}

function localWallDate(day: string, hour: string, minute: string): Date {
  // The capacity engine uses local Date getters for wall-clock arithmetic.
  // Encode the requested workspace wall clock as UTC fields; durations remain exact.
  return new Date(day + 'T' + hour + ':' + minute + ':00Z');
}

function localizeInstant(value: string, timeZone: string): Date {
  const p = dateParts(new Date(value), timeZone);
  return localWallDate(p.year + '-' + p.month + '-' + p.day, p.hour, p.minute);
}

function validDay(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function GET(request: NextRequest) {
  const auth = await authenticateClaudeRequest(request, 'today:read');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data: savedSettings, error: settingsLookupError } = await supabaseAdmin
    .from('user_settings').select('timezone,work_start,work_end,work_days').eq('user_id', auth.userId).maybeSingle();
  if (settingsLookupError) {
    console.error('[claude-day] settings lookup failed', settingsLookupError.message);
    return NextResponse.json({ error: 'Could not read workspace settings.' }, { status: 500 });
  }
  const timeZone = request.nextUrl.searchParams.get('timeZone') || savedSettings?.timezone || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch {
    return NextResponse.json({ error: 'timeZone must be a valid IANA time-zone name.' }, { status: 400 });
  }
  const now = new Date();
  const localNow = dateParts(now, timeZone);
  const today = localNow.year + '-' + localNow.month + '-' + localNow.day;
  const requestedDay = request.nextUrl.searchParams.get('date');
  const day = requestedDay ?? today;
  if (!validDay(day)) return NextResponse.json({ error: 'date must be YYYY-MM-DD.' }, { status: 400 });

  const dayStart = zonedBoundary(day, '00:00', timeZone);
  // Find the next local midnight rather than assuming a 24-hour DST day.
  const nextDayLabel = new Date(day + 'T12:00:00Z');
  nextDayLabel.setUTCDate(nextDayLabel.getUTCDate() + 1);
  const dayEnd = zonedBoundary(nextDayLabel.toISOString().slice(0, 10), '00:00', timeZone);

  const [taskResult, meetingResult, eventResult, jobResult, tripResult] = await Promise.all([
    supabaseQueryTasks(auth.userId),
    supabaseQueryMeetings(auth.userId, dayStart.toISOString(), dayEnd.toISOString()),
    supabaseQueryEvents(auth.userId, dayStart.toISOString(), dayEnd.toISOString()),
    supabaseQueryJobs(auth.userId),
    supabaseQueryTravelTrip(auth.userId, day),
  ]);
  const failure = [taskResult, meetingResult, eventResult, jobResult, tripResult].find((result) => result.error);
  if (failure?.error) {
    console.error('[claude-day] ledger read failed', failure.error);
    return NextResponse.json({ error: 'Could not read the day ledger.' }, { status: 500 });
  }

  const tasks = (taskResult.data ?? []).filter((task) => !task.surface_date || task.surface_date.slice(0, 10) <= day);
  const meetings = (meetingResult.data ?? []).filter((meeting) => meeting.source !== 'outlook');
  const events = (eventResult.data ?? []).filter((event) => event.status !== 'cancelled');
  const jobs = jobResult.data ?? [];
  const settings = savedSettings;
  const jobById = new Map(jobs.map((job) => [job.id, job]));

  // Travel is the canonical trip-day presence record. It stays separate from
  // meetings/calendar commitments and never creates or schedules tasks.
  const trip = tripResult.data ?? null;
  let travelDay: {
    id: string;
    date: string;
    day_start: string | null;
    day_end: string | null;
    arrival_time: string | null;
    departure_time: string | null;
  } | null = null;
  let travelStops: DayTravelStop[] = [];
  if (trip) {
    const travelDayResult = await supabaseAdmin
      .from('trip_days')
      .select('id,date,day_start,day_end,arrival_time,departure_time')
      .eq('trip_id', trip.id)
      .eq('date', day)
      .maybeSingle();
    if (travelDayResult.error) {
      console.error('[claude-day] travel day lookup failed', travelDayResult.error.message);
      return NextResponse.json({ error: 'Could not read the travel day.' }, { status: 500 });
    }
    travelDay = travelDayResult.data ?? null;
    if (travelDay) {
      const travelStopsResult = await supabaseAdmin
        .from('activities')
        .select('id,text,status,stop_kind,presence,estimate_mins,job_id,activity_type,location_text')
        .eq('trip_day_id', travelDay.id)
        .eq('user_id', auth.userId)
        .order('order_index', { ascending: true });
      if (travelStopsResult.error) {
        console.error('[claude-day] travel stops lookup failed', travelStopsResult.error.message);
        return NextResponse.json({ error: 'Could not read the travel stops.' }, { status: 500 });
      }
      travelStops = travelStopsResult.data ?? [];
    }
  }

  const travelWindow = resolveTodayTravelWindow({
    tripIntent: trip?.intent === 'work' || trip?.intent === 'personal' ? trip.intent : null,
    day: travelDay,
    flightScheduled: travelStops.some((stop) => stop.activity_type === 'flight'),
    workStart: settings?.work_start || '08:00',
    workEnd: settings?.work_end || '16:00',
  });

  const commitments = [
    ...meetings.filter((meeting) => meeting.start_time).map((meeting) => ({
      id: meeting.id,
      type: 'meeting',
      title: meeting.text,
      startAt: meeting.start_time,
      endAt: new Date(new Date(meeting.start_time).getTime() + meeting.duration_mins * 60000).toISOString(),
      allDay: false,
      jobId: meeting.job_id ?? null,
      place: meeting.location_text ?? null,
    })),
    ...events.map((event) => ({
      id: event.id,
      type: 'calendar',
      title: event.title,
      startAt: event.start_at,
      endAt: event.end_at,
      allDay: event.all_day,
      jobId: null,
      place: event.location ?? null,
    })),
  ].sort((a, b) => a.startAt.localeCompare(b.startAt));

  let capacity: null | {
    availableMins: number;
    recordedEstimateDemandMins: number;
    placedTaskEstimateMins: number;
    unestimatedTaskCount: number;
    travelBlockedMins: number;
    status: 'clear' | 'comfortable' | 'tight' | 'overloaded' | null;
    workStart: string;
    workEnd: string;
  } = null;
  let travelProjection: ReturnType<typeof deriveDayTravelProjection> | null = null;

  // Today uses the remaining work window. Future dates use the full saved
  // work window from its start; past dates do not pretend to have available
  // capacity. The same capacity engine handles all three cases.
  if (day >= today && settings?.work_start && settings?.work_end && Array.isArray(settings.work_days)) {
    const [workStartHour, workStartMinute] = String(settings.work_start).slice(0, 5).split(':');
    const wallNow = day === today
      ? localWallDate(day, localNow.hour, localNow.minute)
      : localWallDate(day, workStartHour, workStartMinute);
    const capacityMeetings = day === today
      ? meetings
      : meetings.filter((meeting) => meeting.start_time !== null);
    const localMeetings = capacityMeetings.map((meeting) => ({
      ...meeting,
      start_time: meeting.start_time ? localizeInstant(meeting.start_time, timeZone).toISOString() : null,
    }));
    const localEvents = events.map((event) => ({
      ...event,
      start_at: localizeInstant(event.start_at, timeZone).toISOString(),
      end_at: localizeInstant(event.end_at, timeZone).toISOString(),
    }));
    const derived = deriveTodayCapacity({
      tasks: tasks as never,
      meetings: localMeetings as never,
      calendarEvents: localEvents as never,
      now: wallNow,
      workDays: settings.work_days,
      workStart: travelWindow.startClock,
      workEnd: travelWindow.endClock,
      clampToWorkStart: travelWindow.flightShaped,
    });
    travelProjection = deriveDayTravelProjection({
      stops: travelStops,
      minutesLeftInWorkWindow: derived.minutesLeftToday,
      fullWorkWindowMins: Math.max(derived.workEndMinutes - derived.workStartMinutes, 1),
      availableTaskMins: derived.taskCapacity,
    });
    const dayTasks = derived.visibleTasks.filter((task) =>
      task.status !== 'done' &&
      task.time_role !== 'conditional' &&
      isTaskDemandForDay(task, day)
    );
    const recordedEstimateDemandMins = dayTasks
      .reduce((sum, task) => sum + Math.max(0, Number(task.estimate_mins || 0) - Number(task.logged_mins || 0)), 0);
    const placedTaskEstimateMins = dayTasks
      .filter((task) => !!task.intended_time && !(task.surface_date && task.surface_date.slice(0, 10) < day))
      .reduce((sum, task) => sum + Math.max(0, Number(task.estimate_mins || 0) - Number(task.logged_mins || 0)), 0);
    const unestimatedTaskCount = dayTasks.filter((task) => Number(task.estimate_mins || 0) <= 0).length;
    const availableMins = Math.max(0, Math.round(travelProjection.taskCapacity));
    const status = unestimatedTaskCount > 0 ? null :
      recordedEstimateDemandMins === 0 ? 'clear' :
      recordedEstimateDemandMins > availableMins ? 'overloaded' :
      recordedEstimateDemandMins >= availableMins * 0.8 ? 'tight' : 'comfortable';
    capacity = {
      availableMins,
      recordedEstimateDemandMins,
      placedTaskEstimateMins,
      unestimatedTaskCount,
      travelBlockedMins: travelProjection.blockedMins,
      status,
      workStart: travelWindow.startClock,
      workEnd: travelWindow.endClock,
    };
  }

  const periods = DAY_SEGMENTS
    .filter((segment) => segment.id !== 'overnight')
    .map((segment) => ({
      id: segment.id,
      label: segment.label,
      start: segment.range[0],
      end: segment.range[1],
    }));
  const openWork = tasks.filter((task) => task.status !== 'done').map((task) => {
    const surfaceDate = task.surface_date?.slice(0, 10) ?? null;
    const isCarriedForward = surfaceDate !== null && surfaceDate < day;
    // A clock time belongs to the day on which the task was surfaced.
    const intendedTime = isCarriedForward ? null : task.intended_time ?? null;
    const explicitMinute = taskMinute(intendedTime);
    const inferredMinute = !isCarriedForward && explicitMinute == null
      ? inferredDayPartMinute({
          task: {
            id: task.id,
            text: task.text,
            original_input: task.original_input,
            intended_time: intendedTime,
            time_role: task.time_role,
          },
          remainingForThis: 0,
        })
      : null;
    const minute = explicitMinute ?? inferredMinute;
    const period = minute == null ? null : periods.find((item) => minute >= item.start && minute < item.end)?.id ?? null;
    const placementState = task.time_role === 'conditional'
      ? 'waiting'
      : !isCarriedForward && task.time_role === 'event' && !intendedTime && Number(task.estimate_mins || 0) >= 240
        ? 'day_anchor'
        : explicitMinute !== null
          ? 'timed'
          : inferredMinute !== null
            ? 'day_part'
            : task.job_id || task.location_text
              ? 'grounded'
              : 'unscheduled';
    return {
      id: task.id,
      title: task.text,
      status: task.status,
      updatedAt: task.updated_at ?? null,
      remainingEstimateMins: Math.max(0, Number(task.estimate_mins || 0) - Number(task.logged_mins || 0)),
      durationKnown: Number(task.estimate_mins || 0) > 0,
      dueDate: task.due_date ?? null,
      intendedTime,
      period,
      timeRole: task.time_role ?? null,
      surfaceDate,
      isCarriedForward,
      isOverdue: Boolean(task.due_date && task.due_date.slice(0, 10) < day),
      dueState: !task.due_date ? 'none' : task.due_date.slice(0, 10) < day ? 'overdue' : task.due_date.slice(0, 10) === day ? 'due' : 'upcoming',
      placementState,
      job: task.job_id ? {
        id: task.job_id,
        name: jobById.get(task.job_id)?.name ?? null,
        location: jobById.get(task.job_id)?.location_text ?? null,
      } : null,
      place: task.location_text ?? null,
    };
  });

  const jobsSummary = jobs.map((job) => {
    const jobTasks = tasks.filter((task) => task.job_id === job.id);
    return {
      id: job.id,
      name: job.name,
      openTaskCount: jobTasks.filter((task) => task.status !== 'done').length,
      location: job.location_text ?? null,
      todayTaskCount: jobTasks.filter((task) => task.status !== 'done' && (
        (task.surface_date && task.surface_date.slice(0, 10) <= day) ||
        (!task.surface_date && day === today && !!task.intended_time)
      )).length,
    };
  });

  const canReadTravelDetails = auth.scopes.includes('travel:read');
  const travel = trip && travelDay ? {
    present: true,
    ...(canReadTravelDetails ? {
      trip: { id: trip.id, name: trip.name, intent: trip.intent ?? null },
      day: {
        id: travelDay.id,
        date: travelDay.date,
        dayStart: travelDay.day_start,
        dayEnd: travelDay.day_end,
        arrivalTime: travelDay.arrival_time,
        departureTime: travelDay.departure_time,
      },
      stops: travelStops.map((stop) => ({
        id: stop.id,
        title: stop.text,
        status: stop.status,
        stopKind: stop.stop_kind,
        presence: stop.presence,
        estimateMins: stop.estimate_mins,
        location: stop.location_text ?? null,
        job: stop.job_id ? {
          id: stop.job_id,
          name: jobById.get(stop.job_id)?.name ?? null,
          location: jobById.get(stop.job_id)?.location_text ?? null,
        } : null,
      })),
    } : {}),
    impact: travelProjection ? {
      mode: travelProjection.mode,
      blockedMins: travelProjection.blockedMins,
      requestedBlockedMins: travelProjection.requestedBlockedMins,
      workStopCount: travelProjection.workStopCount,
      summaryLabel: travelProjection.summaryLabel,
    } : null,
  } : null;

  return NextResponse.json({
    schemaVersion: 1,
    authority: 'read_only',
    day,
    timeZone,
    generatedAt: new Date().toISOString(),
    capacity,
    periods,
    commitments,
    travel,
    openWork,
    jobs: jobsSummary,
    writeContract: { scope: 'capture_proposals_only', reviewRequired: true, proposalShape: 'CaptureProposalItem[]', commitAuthority: 'commitCaptureProposals', directConfirmedWrites: 'separate_scoped_tools', autonomousMutation: false },
  });
}

async function supabaseQueryTasks(userId: string) {
  return supabaseAdmin.from('tasks')
    .select('id,text,original_input,status,estimate_mins,logged_mins,surface_date,due_date,intended_time,time_role,job_id,location_text,order_index,created_at,updated_at,started_at')
    .eq('user_id', userId).neq('status', 'done').order('order_index', { ascending: true });
}
async function supabaseQueryMeetings(userId: string, start: string, end: string) {
  return supabaseAdmin.from('meetings')
    .select('id,text,duration_mins,start_time,source,job_id,location_text')
    .eq('user_id', userId).or('start_time.is.null,and(start_time.gte.' + start + ',start_time.lt.' + end + ')');
}
async function supabaseQueryEvents(userId: string, start: string, end: string) {
  return supabaseAdmin.from('calendar_events')
    .select('id,title,start_at,end_at,all_day,location,status')
    .eq('user_id', userId).neq('status', 'cancelled')
    .lt('start_at', end).gt('end_at', start);
}
async function supabaseQueryJobs(userId: string) {
  return supabaseAdmin.from('jobs').select('id,name,location_text').eq('user_id', userId);
}
async function supabaseQueryTravelTrip(userId: string, day: string) {
  return supabaseAdmin.from('trips')
    .select('id,name,intent')
    .eq('user_id', userId)
    .lte('start_date', day)
    .gte('end_date', day)
    .order('start_date', { ascending: true })
    .limit(1)
    .maybeSingle();
}
