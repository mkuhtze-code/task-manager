import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { deriveTodayCapacity, isTaskDemandForDay } from '@/lib/today/dayCapacity';
import { buildWhatNext } from '@/lib/intelligence/dayIntelligence';
import { loadWaitingOn } from '@/lib/intelligence/waitingOnServer';
import { DAY_SEGMENTS, inferredDayPartMinute, taskMinute } from '@/lib/today/dayObject';
import { deriveDayTravelProjection } from '@/lib/today/dayTravelProjection';
import { resolveTodayTravelWindow } from '@/lib/today/travelRegime';
import type { Task } from '@/lib/taskTypes';
import { buildMultiDayAllocation } from '@/lib/thinking/v3/multiDay';
import { buildRuntimeObservations } from '@/lib/thinking/runtimeObservations';
import { fetchDurationHistory } from '@/lib/thinking/loadDurationHistory';
import { computeAvailability, buildDayCommitments } from '@/lib/calendar/planning';
import { deriveTravelDayCommitments } from '@/lib/today/travelDayCommitments';
import { profileFromSettings } from '@/lib/userProfile';
import { calendarDateOffset, localDateStrInTimeZone } from '@/lib/travelContext';
import { listTravelDisruptions } from '@/lib/travel/travelDisruptionOperations';
import { buildUniversalContextSnapshot } from '@/lib/cpu/context/contract';
import { buildOperationalReasoning } from '@/lib/intelligence/operationalReasoning';

export const runtime = 'nodejs';

type DayTravelStop = Parameters<typeof deriveDayTravelProjection>[0]['stops'][number] & {
  activity_type?: string | null;
  location_text?: string | null;
  time_type?: string | null;
  fixed_time?: string | null;
  drive_mins_to_next?: number | null;
  order_index?: number | null;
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
  // The capacity and planner engines use local Date getters for wall-clock
  // arithmetic. Build a Date whose local fields are the requested workspace
  // wall clock, so the server's own time zone cannot leak into the result.
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, Number(hour), Number(minute), 0, 0);
}

/**
 * The same wall clock encoded in UTC fields. The shared reasoning pipeline
 * takes its clock in this form; nothing else here should.
 */
function wallClockUtc(day: string, hour: string, minute: string): Date {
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
    .from('user_settings').select('timezone,work_start,work_end,work_days,role,work_type,carry_style,day_shape,soft_cost_scale,same_day_protection,jobs_emphasis,travel_emphasis,meetings_emphasis,onboarding_answers').eq('user_id', auth.userId).maybeSingle();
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
  const horizonEndLabelDate = new Date(day + 'T12:00:00Z');
  horizonEndLabelDate.setUTCDate(horizonEndLabelDate.getUTCDate() + 14);
  const horizonEndLabel = horizonEndLabelDate.toISOString().slice(0, 10);
  const horizonEnd = zonedBoundary(horizonEndLabel, '00:00', timeZone);

  const [taskResult, meetingResult, eventResult, jobResult, tripResult, durationHistory, futureMeetingResult, futureEventResult, futureTripResult] = await Promise.all([
    supabaseQueryTasks(auth.userId),
    supabaseQueryMeetings(auth.userId, dayStart.toISOString(), dayEnd.toISOString(), day),
    supabaseQueryEvents(auth.userId, dayStart.toISOString(), dayEnd.toISOString()),
    supabaseQueryJobs(auth.userId),
    supabaseQueryTravelTrip(auth.userId, day, requestedDay === null),
    fetchDurationHistory(supabaseAdmin, auth.userId, 250),
    supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,planned_date,source,job_id,location_text').eq('user_id', auth.userId).gte('start_time', dayEnd.toISOString()).lt('start_time', horizonEnd.toISOString()).neq('source', 'outlook'),
    supabaseAdmin.from('calendar_events').select('id,title,start_at,end_at,all_day,location,status').eq('user_id', auth.userId).neq('status', 'cancelled').lt('start_at', horizonEnd.toISOString()).gt('end_at', dayEnd.toISOString()),
    supabaseAdmin.from('trips').select('id,name,start_date,end_date,intent').eq('user_id', auth.userId).lte('start_date', horizonEndLabel).gte('end_date', nextDayLabel.toISOString().slice(0, 10)),
  ]);
  const failure = [taskResult, meetingResult, eventResult, jobResult, tripResult].find((result) => result.error);
  if (failure?.error) {
    console.error('[claude-day] ledger read failed', failure.error);
    return NextResponse.json({ error: 'Could not read the day ledger.' }, { status: 500 });
  }

  const plannerSourceTasks = taskResult.data ?? [];
  const tasks = plannerSourceTasks.filter((task) => !task.surface_date || task.surface_date.slice(0, 10) <= day);
  const meetings = (meetingResult.data ?? []).filter((meeting) => meeting.source !== 'outlook' && !['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled'));
  const events = (eventResult.data ?? []).filter((event) => event.status !== 'cancelled');
  const jobs = jobResult.data ?? [];
  const settings = savedSettings;
  const canReadTravelDetails = auth.scopes.includes('travel:read');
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
    drive_from_base_mins: number | null;
  } | null = null;
  let travelStops: DayTravelStop[] = [];
  if (trip) {
    const travelDayResult = await supabaseAdmin
      .from('trip_days')
      .select('id,date,day_start,day_end,arrival_time,departure_time,drive_from_base_mins')
      .eq('trip_id', trip.id)
      .eq('date', trip.local_date)
      .maybeSingle();
    if (travelDayResult.error) {
      console.error('[claude-day] travel day lookup failed', travelDayResult.error.message);
      return NextResponse.json({ error: 'Could not read the travel day.' }, { status: 500 });
    }
    travelDay = travelDayResult.data ?? null;
    if (travelDay) {
      const travelStopsResult = await supabaseAdmin
        .from('activities')
        .select('id,text,status,stop_kind,presence,estimate_mins,job_id,activity_type,location_text,time_type,fixed_time,drive_mins_to_next,order_index')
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
    day: travelDay?.date === day ? travelDay : null,
    flightScheduled: travelDay?.date === day && travelStops.some((stop) => stop.activity_type === 'flight'),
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
  let dayPlan: Record<string, unknown> | null = null;
  // Thinking V3 inputs for the shared reasoning pipeline. Supplied only when
  // the day model is actually computed, so a missing window never reads clear.
  let operationalDayInput: Omit<
    Parameters<typeof buildOperationalReasoning>[0],
    'snapshot' | 'day' | 'timeZone'
  > | null = null;

  // Today uses the remaining work window. Future dates use the full saved
  // work window from its start; past dates do not pretend to have available
  // capacity. The same capacity engine handles all three cases.
  if (day >= today && settings?.work_start && settings?.work_end && Array.isArray(settings.work_days)) {
    const [workStartHour, workStartMinute] = String(settings.work_start).slice(0, 5).split(':');
    const wallNow = day === today
      ? localWallDate(day, localNow.hour, localNow.minute)
      : localWallDate(day, workStartHour, workStartMinute);
    const reasoningNow = day === today
      ? wallClockUtc(day, localNow.hour, localNow.minute)
      : wallClockUtc(day, workStartHour, workStartMinute);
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
    // A Trip-local calendar date can differ from the workspace date near
    // midnight. Never apply tomorrow's (or yesterday's) travel presence to
    // this workspace-day capacity calculation.
    if (travelDay?.date === day) {
      travelProjection = deriveDayTravelProjection({
        stops: travelStops,
        minutesLeftInWorkWindow: derived.minutesLeftToday,
        fullWorkWindowMins: Math.max(derived.workEndMinutes - derived.workStartMinutes, 1),
        availableTaskMins: derived.taskCapacity,
      });
    }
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
    const availableMins = Math.max(0, Math.round(travelProjection?.taskCapacity ?? derived.taskCapacity));
    const status = unestimatedTaskCount > 0 ? null :
      recordedEstimateDemandMins === 0 ? 'clear' :
      recordedEstimateDemandMins > availableMins ? 'overloaded' :
      recordedEstimateDemandMins >= availableMins * 0.8 ? 'tight' : 'comfortable';
    capacity = {
      availableMins,
      recordedEstimateDemandMins,
      placedTaskEstimateMins,
      unestimatedTaskCount,
      travelBlockedMins: travelProjection?.blockedMins ?? 0,
      status,
      workStart: travelWindow.startClock,
      workEnd: travelWindow.endClock,
    };

    // Use the same deterministic allocation engine as Today and Selected Day.
    // This read-only snapshot exposes actual requested-day placements, not a
    // separately reconstructed approximation of task placement.
    const plannerTasks = plannerSourceTasks.map((task, index) => ({
      ...task,
      source: task.source === 'came_up' || task.source === 'starter' ? task.source : 'planned',
      estimate_mins: Number(task.estimate_mins || 0),
      logged_mins: Number(task.logged_mins || 0),
      started_at: task.started_at ?? null,
      due_today: Boolean(task.due_today),
      order_index: Number(task.order_index ?? index),
      created_at: task.created_at ?? new Date(0).toISOString(),
      surface_date: task.surface_date ?? null,
      intended_time: (task.surface_date && task.surface_date.slice(0, 10) < day) || (task.due_date && task.due_date.slice(0, 10) < day) ? null : task.intended_time ?? null,
      location_text: task.location_text ?? null,
      lat: null,
      lng: null,
      requires_visit: null,
      drive_mins_to_next: 0,
      route_polyline: null,
      info: '',
      job_id: task.job_id ?? null,
      original_input: task.original_input ?? null,
      time_role: task.time_role ?? null,
      trigger_condition: task.trigger_condition ?? null,
    })) as Task[];
    const plannerCommitments = [
      ...localMeetings.filter((meeting) => meeting.start_time).map((meeting) => ({
        start: new Date(meeting.start_time as string),
        end: new Date(new Date(meeting.start_time as string).getTime() + Number(meeting.duration_mins || 0) * 60000),
      })),
      ...localEvents.map((event) => ({ start: new Date(event.start_at), end: new Date(event.end_at) })),
    ];
    const untimedMeetingReserve = day === today ? meetings
      .filter((meeting) => !meeting.start_time)
      .reduce((sum, meeting) => sum + Math.max(0, Number(meeting.duration_mins || 0)), 0) : 0;
    const futureMeetingRows = (futureMeetingResult.data ?? []).filter((meeting: any) => !['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled'));
    const futureEventRows = futureEventResult.data ?? [];
    const futureTrips = Array.isArray(futureTripResult.data) ? futureTripResult.data : [];
    const futureTripIds = [...new Set(futureTrips.map((item: any) => item.id).filter(Boolean))];
    const futureTripDayResult = futureTripIds.length
      ? await supabaseAdmin.from('trip_days').select('id,trip_id,date').in('trip_id', futureTripIds).gte('date', nextDayLabel.toISOString().slice(0, 10)).lt('date', horizonEndLabel)
      : { data: [], error: null };
    const futureTripDays = Array.isArray(futureTripDayResult.data) ? futureTripDayResult.data : [];
    const futureActivitiesResult = futureTripDays.length
      ? await supabaseAdmin.from('activities').select('id,text,activity_type,fixed_time,time_type,location_text,trip_day_id,status,stop_kind,presence,estimate_mins,job_id').eq('user_id', auth.userId).in('trip_day_id', futureTripDays.map((item: any) => item.id))
      : { data: [], error: null };
    const futureActivities = futureActivitiesResult.data ?? [];
    const futurePlanningUnavailable = Boolean(
      futureMeetingResult.error || futureEventResult.error || futureTripResult.error ||
      futureTripDayResult.error || futureActivitiesResult.error
    );
    const planningStartMins = Number(travelWindow.startClock.slice(0, 2)) * 60 + Number(travelWindow.startClock.slice(3, 5));
    const planningEndMins = Number(travelWindow.endClock.slice(0, 2)) * 60 + Number(travelWindow.endClock.slice(3, 5));
    const futureDays = [];
    for (let offset = 1; offset < 14; offset += 1) {
      const futureDateObj = new Date(day + 'T12:00:00Z');
      futureDateObj.setUTCDate(futureDateObj.getUTCDate() + offset);
      const futureDate = futureDateObj.toISOString().slice(0, 10);
      const futureStart = zonedBoundary(futureDate, '00:00', timeZone);
      const futureEndDateObj = new Date(futureDate + 'T12:00:00Z');
      futureEndDateObj.setUTCDate(futureEndDateObj.getUTCDate() + 1);
      const futureEnd = zonedBoundary(futureEndDateObj.toISOString().slice(0, 10), '00:00', timeZone);
      const dayMeetings = futureMeetingRows.filter((meeting: any) =>
        meeting.start_time && dateParts(new Date(meeting.start_time), timeZone).year + '-' +
          dateParts(new Date(meeting.start_time), timeZone).month + '-' +
          dateParts(new Date(meeting.start_time), timeZone).day === futureDate
      ).map((meeting: any) => ({
        ...meeting,
        start_time: meeting.start_time ? localizeInstant(meeting.start_time, timeZone).toISOString() : null,
      }));
      const dayEvents = futureEventRows.filter((event: any) =>
        new Date(event.end_at).getTime() > futureStart.getTime() &&
        new Date(event.start_at).getTime() < futureEnd.getTime()
      ).map((event: any) => ({
        ...event,
        start_at: localizeInstant(event.start_at, timeZone).toISOString(),
        end_at: localizeInstant(event.end_at, timeZone).toISOString(),
      }));
      const commitmentsForDay = buildDayCommitments({ calendarEvents: dayEvents, meetings: dayMeetings });
      const futureDayStart = localWallDate(futureDate, travelWindow.startClock.slice(0, 2), travelWindow.startClock.slice(3, 5));
      const isWorkDay = settings.work_days.includes(futureDayStart.getDay()) && planningEndMins > planningStartMins;
      const fixedTaskCommitments = plannerTasks
        .filter((task) => {
          if (!task.intended_time || !/^\d{1,2}:\d{2}$/.test(task.intended_time) || task.estimate_mins <= 0 || task.time_role === 'deadline') return false;
          const surfaceDate = task.surface_date?.slice(0, 10);
          const dueDate = task.due_date?.slice(0, 10);
          if (dueDate && dueDate < day) return false;
          const fixedDate = surfaceDate ? (surfaceDate >= day ? surfaceDate : day) : (dueDate && dueDate >= day ? dueDate : day);
          return fixedDate === futureDate;
        })
        .map((task) => {
          const [hour, minute] = task.intended_time!.split(':').map(Number);
          const startAt = localWallDate(futureDate, String(hour).padStart(2, '0'), String(minute).padStart(2, '0'));
          return { start: startAt, end: new Date(startAt.getTime() + Math.max(0, task.estimate_mins - task.logged_mins) * 60000) };
        });
      const availability = computeAvailability({
        now: futureDayStart,
        workStartMins: planningStartMins,
        workEndMins: planningEndMins,
        isWorkDay,
        commitments: [...commitmentsForDay, ...fixedTaskCommitments],
      });
      const dayTripDays = futureTripDays.filter((tripDay: any) => tripDay.date === futureDate);
      const dayActivities = futureActivities.filter((activity: any) =>
        dayTripDays.some((tripDay: any) => tripDay.id === activity.trip_day_id)
      );
      const travelCommitments = dayTripDays.flatMap((tripDay: any) => {
        const tripRow = futureTrips.find((item: any) => item.id === tripDay.trip_id);
        return tripRow
          ? deriveTravelDayCommitments(dayActivities.filter((activity: any) => activity.trip_day_id === tripDay.id), futureDate, tripRow.id).planning
          : [];
      });
      const futureTravel = deriveDayTravelProjection({
        stops: dayActivities,
        minutesLeftInWorkWindow: isWorkDay ? Math.max(0, planningEndMins - planningStartMins) : 0,
        fullWorkWindowMins: Math.max(0, planningEndMins - planningStartMins),
        availableTaskMins: availability.availableMinutes,
      });
      futureDays.push({
        date: futureDate,
        commitments: [...commitmentsForDay, ...travelCommitments],
        reservedMins: Math.max(0, availability.availableMinutes - futureTravel.taskCapacity),
        ...(futurePlanningUnavailable ? { unavailableReason: 'Future calendar and Travel commitments could not be verified.' } : {}),
      });
    }
    const planningProfile = profileFromSettings(settings ?? {});
    const planningRuntime = buildRuntimeObservations(durationHistory, {
      userId: auth.userId,
      updatedAt: now.toISOString(),
      timezone: timeZone,
      softFloorMins: planningProfile.softFloorBaseMins,
      anchorSameDayRate: planningProfile.anchorSameDayRate,
      flexibleSameDayRate: planningProfile.flexibleSameDayRate,
    });
    const allocation = buildMultiDayAllocation({
      startDate: day,
      now: wallNow,
      horizonDays: 14,
      workDays: settings.work_days,
      workStart: travelWindow.startClock,
      workEnd: travelWindow.endClock,
      tasks: plannerTasks,
      history: durationHistory,
      runtime: planningRuntime,
      days: [{
        date: day,
        commitments: plannerCommitments,
        reservedMins: untimedMeetingReserve + Math.max(0, travelProjection?.blockedMins ?? 0),
      }, ...futureDays],
    });
    const requestedPlanDay = allocation.days.find((item) => item.date === day);
    const toAssignment = (assignment: (typeof allocation.assignments)[string]) => ({
      taskId: assignment.taskId,
      date: assignment.date,
      fixed: assignment.fixed,
      projectedStartAt: assignment.projectedStartMs == null ? null : new Date(assignment.projectedStartMs).toISOString(),
      projectedEndAt: assignment.projectedEndMs == null ? null : new Date(assignment.projectedEndMs).toISOString(),
      durationKnown: assignment.durationKnown,
      reason: assignment.reason,
    });
    const assignments = Object.values(allocation.assignments).map(toAssignment);
    dayPlan = {
      authority: 'deterministic_multi_day_allocator',
      scope: '14_day_horizon',
      requestedDate: day,
      startDate: allocation.startDate,
      endDate: allocation.endDate,
      days: allocation.days.map((item) => ({
        date: item.date,
        isWorkDay: item.isWorkDay,
        availableMins: item.availableMins,
        placedTaskIds: [
          ...item.taskIds,
          ...Object.values(allocation.assignments).filter((assignment) => assignment.date === item.date && assignment.fixed).map((assignment) => assignment.taskId),
        ],
      })),
      placedTaskIds: [
        ...(requestedPlanDay?.taskIds ?? []),
        ...Object.values(allocation.assignments).filter((assignment) => assignment.date === day && assignment.fixed).map((assignment) => assignment.taskId),
      ],
      assignments,
      unplaced: allocation.unallocatedIds.map((taskId) => ({
        taskId,
        reason: allocation.unallocatedReasons[taskId] ?? 'No placement was produced within the planning horizon.',
      })),
      freeWindows: (requestedPlanDay?.plan?.freeWindows ?? []).map((window) => ({
        startAt: new Date(window.startMs).toISOString(),
        endAt: new Date(window.endMs).toISOString(),
        minutes: window.mins,
      })),
    };
    operationalDayInput = {
      now: reasoningNow,
      remainingWindowMins: availableMins,
      workEndMins: planningEndMins,
      history: durationHistory,
      runtime: planningRuntime,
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
    const deadlineTime = task.time_role === 'deadline' ? task.intended_time ?? null : null;
    const intendedTime = isCarriedForward || task.time_role === 'deadline' || (task.due_date && task.due_date.slice(0, 10) < day) ? null : task.intended_time ?? null;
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
      deadlineTime,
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
    const jobTasks = plannerSourceTasks.filter((task) => task.job_id === job.id);
    return {
      id: job.id,
      name: job.name,
      openTaskCount: jobTasks.filter((task) => task.status !== 'done').length,
      location: job.location_text ?? null,
      scheduledDate: job.scheduled_date ?? null,
      todayTaskCount: jobTasks.filter((task) => task.status !== 'done' &&
        isTaskDemandForDay(task, day) &&
        ((task.surface_date && task.surface_date.slice(0, 10) <= day) ||
        (!task.surface_date && day === today && !!task.intended_time))
      ).length,
    };
  });

  let travelDisruptions: Array<Record<string, unknown>> = [];
  if (trip && travelDay && canReadTravelDetails) {
    try {
      const result = await listTravelDisruptions(auth.userId, { tripId: trip.id, limit: 100 });
      const stopIds = new Set(travelStops.map((stop) => stop.id));
      travelDisruptions = result.disruptions
        .filter((item) => item.status === 'open' || item.status === 'acknowledged')
        .filter((item) => {
          const impact = item.impact_snapshot as { nextFixedActivityId?: string | null } | null;
          return item.trip_day_id === travelDay.id || (item.activity_id && stopIds.has(item.activity_id)) ||
            (impact?.nextFixedActivityId && stopIds.has(impact.nextFixedActivityId));
        })
        .map((item) => ({
          id: item.id, tripId: item.trip_id, tripDayId: item.trip_day_id ?? null,
          activityId: item.activity_id ?? null, title: item.title, kind: item.kind,
          status: item.status, evidenceStatus: item.evidence_status, observedAt: item.observed_at,
          impact: item.impact_snapshot,
        }));
    } catch (error) {
      console.error('[claude-day] Travel disruption assessment failed', error);
      return NextResponse.json({ error: 'Could not assess Travel disruptions.' }, { status: 500 });
    }
  }
  const travel = trip && travelDay ? {
    present: true,
    ...(canReadTravelDetails ? {
      trip: { id: trip.id, name: trip.name, intent: trip.intent ?? null, timeZone: trip.time_zone, localDate: trip.local_date },
      day: {
        id: travelDay.id,
        date: travelDay.date,
        dayStart: travelDay.day_start,
        dayEnd: travelDay.day_end,
        arrivalTime: travelDay.arrival_time,
        departureTime: travelDay.departure_time,
        baseDriveMins: travelDay.drive_from_base_mins ?? null,
      },
      disruptions: travelDisruptions,
      stops: travelStops.map((stop) => ({
        id: stop.id,
        title: stop.text,
        status: stop.status,
        stopKind: stop.stop_kind,
        presence: stop.presence,
        estimateMins: stop.estimate_mins,
        timeType: stop.time_type ?? null,
        fixedTime: stop.fixed_time ?? null,
        driveMinsToNext: stop.drive_mins_to_next ?? null,
        orderIndex: stop.order_index ?? null,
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

  const contextCapturedAt = new Date().toISOString();
  const contextProvenance = (source: string, note?: string) => ({
    source,
    capturedAt: contextCapturedAt,
    asOf: day,
    completeness: 'complete' as const,
    note: note ?? null,
  });
  const contextClockMinutes = (value: string | null | undefined): number | null => {
    if (!value || !/^\\d{1,2}:\\d{2}$/.test(value)) return null;
    const [hour, minute] = value.split(':').map(Number);
    return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
  };
  const universalContext = buildUniversalContextSnapshot({
    // The snapshot is already scoped to this authenticated user. Avoid
    // exposing the internal account identifier in the MCP/Claude payload.
    userId: null,
    surface: 'claude.read_day',
    capturedAt: contextCapturedAt,
    timeZone,
    maxItems: 300,
    slices: {
      tasks: {
        items: plannerSourceTasks.map((task: any) => ({
          id: task.id,
          text: task.text,
          status: task.status === 'active' ? 'active' as const : task.status === 'done' ? 'done' as const : 'open' as const,
          estimateMins: Number(task.estimate_mins || 0),
          remainingMins: Math.max(0, Number(task.estimate_mins || 0) - Number(task.logged_mins || 0)),
          surfaceDate: task.surface_date ?? null,
          dueDate: task.due_date ?? null,
          intendedTime: task.intended_time ?? null,
          timeRole: task.time_role ?? null,
          placementState: task.intended_time ? 'timed' : 'flexible',
          isCarriedForward: Boolean(task.surface_date && task.surface_date.slice(0, 10) < day),
          durationKnown: Number(task.estimate_mins || 0) > 0,
          jobId: task.job_id ?? null,
          locationText: task.location_text ?? null,
        })),
        knownCount: plannerSourceTasks.length,
        availability: 'available',
        provenance: contextProvenance('claude.read_day.tasks', 'Open task ledger; completed-task history is not included in this slice.'),
      },
      jobs: {
        items: jobs.map((job: any) => ({
          id: job.id,
          name: job.name,
          locationText: job.location_text ?? null,
          scheduledDate: job.scheduled_date ?? null,
        })),
        knownCount: jobs.length,
        availability: 'available',
        provenance: contextProvenance('claude.read_day.jobs', 'Workspace Job records; task counts and linked records are separate slices.'),
      },
      meetings: {
        items: meetings.map((meeting: any) => ({
          id: meeting.id,
          text: meeting.text,
          startAt: meeting.start_time ?? null,
          durationMins: Number(meeting.duration_mins || 0),
          endAt: meeting.start_time && Number(meeting.duration_mins || 0) > 0
            ? new Date(new Date(meeting.start_time).getTime() + Number(meeting.duration_mins) * 60000).toISOString()
            : null,
          status: meeting.status ?? null,
          plannedDate: meeting.planned_date ?? null,
          timeLabel: meeting.start_time ? null : 'No fixed time',
          jobId: meeting.job_id ?? null,
          locationText: meeting.location_text ?? null,
        })),
        knownCount: meetings.length,
        availability: 'available',
        provenance: contextProvenance('claude.read_day.meetings', 'Meetings for the requested workspace-local day, including untimed commitments.'),
      },
      calendar: {
        items: events.map((event: any) => ({
          id: event.id,
          title: event.title,
          startAt: event.start_at,
          endAt: event.end_at,
          allDay: Boolean(event.all_day),
          locationText: event.location ?? null,
          status: event.status ?? null,
        })),
        knownCount: events.length,
        availability: 'available',
        provenance: contextProvenance('claude.read_day.calendar_events', 'Calendar events overlapping the requested workspace-local day.'),
      },
      travel: {
        items: canReadTravelDetails && trip && travelDay ? [{
          tripId: trip.id,
          tripName: trip.name,
          intent: trip.intent === 'work' || trip.intent === 'personal' ? trip.intent : null,
          dayId: travelDay.id,
          dayDate: travelDay.date,
          timeZone: trip.time_zone || 'UTC',
          dayStartMins: contextClockMinutes(travelDay.day_start),
          dayEndMins: contextClockMinutes(travelDay.day_end),
          plannedMins: travelProjection?.blockedMins ?? null,
          baseDriveMins: travelDay.drive_from_base_mins ?? null,
          remainingMins: travelProjection?.taskCapacity ?? null,
          stops: travelStops.map((stop, index) => ({
            id: stop.id,
            label: stop.text || 'Travel stop',
            order: stop.order_index ?? index,
            fixedTime: stop.fixed_time ?? null,
            timeType: stop.time_type ?? null,
            activityType: stop.activity_type ?? null,
            stopKind: stop.stop_kind ?? null,
            presence: stop.presence ?? null,
            jobId: stop.job_id ?? null,
            durationMins: stop.estimate_mins ?? null,
            driveMinsToNext: stop.drive_mins_to_next ?? null,
            status: stop.status ?? null,
            locationText: stop.location_text ?? null,
          })),
        }] : [],
        knownCount: canReadTravelDetails ? (trip && travelDay ? 1 : 0) : null,
        availability: canReadTravelDetails ? 'available' : 'partial',
        provenance: {
          ...contextProvenance('claude.read_day.travel', 'The active Trip-local day; Trip timezone is carried separately from workspace timezone.'),
          completeness: canReadTravelDetails ? 'complete' as const : 'partial' as const,
          note: canReadTravelDetails ? null : 'Travel details are withheld by the credential scope; only derived capacity impact is available.',
        },
      },
    },
    evidence: travelDisruptions.map((disruption) => ({
      id: String(disruption.id),
      kind: 'observation' as const,
      source: 'travel.disruption',
      sourceId: String(disruption.id),
      observedAt: typeof disruption.observedAt === 'string' ? disruption.observedAt : contextCapturedAt,
      confidence: 'medium' as const,
      scope: 'day' as const,
      subjectId: typeof disruption.activityId === 'string' ? disruption.activityId : null,
      summary: 'Active travel disruption: ' + String(disruption.title ?? 'Untitled disruption'),
      refs: [String(disruption.id)],
    })),
  });

  // One reasoning pipeline for this surface too. MCP dokkit_read_day inherits
  // the same result through this route, so the two cannot disagree.
  const operationalReasoning = buildOperationalReasoning({
    snapshot: universalContext,
    day,
    timeZone,
    ...(operationalDayInput ?? {}),
  });

  // Shared what-next line. MCP reads inherit it, so the agent and the screen
  // give the same pick and the same reason.
  const whatNextWorkStartMins = Number(travelWindow.startClock.slice(0, 2)) * 60 + Number(travelWindow.startClock.slice(3, 5));
  const whatNextWorkEndMins = Number(travelWindow.endClock.slice(0, 2)) * 60 + Number(travelWindow.endClock.slice(3, 5));
  const whatNextCommitments: Array<{ start: Date; end: Date; title?: string | null }> = [
    ...(commitments ?? []).map((item: any) => ({
      start: localizeInstant(item.startAt, timeZone),
      end: localizeInstant(item.endAt, timeZone),
      title: item.title ?? null,
    })),
    ...(travelDay?.date === day
      ? deriveTravelDayCommitments(travelStops as never, day, trip?.id ?? 'trip', { timeZone: trip?.time_zone || timeZone }).planning
      : []),
  ];
  if (travelProjection && ['all_day', 'work_hours'].includes(travelProjection.mode)) {
    whatNextCommitments.push({
      start: localWallDate(day, travelWindow.startClock.slice(0, 2), travelWindow.startClock.slice(3, 5)),
      end: localWallDate(day, travelWindow.endClock.slice(0, 2), travelWindow.endClock.slice(3, 5)),
      title: trip?.name ?? 'Travel',
    });
  }
  const whatNextNow = localWallDate(
    day,
    day === today ? localNow.hour : travelWindow.startClock.slice(0, 2),
    day === today ? localNow.minute : travelWindow.startClock.slice(3, 5),
  );
  const whatNext = buildWhatNext({
    tasks: plannerSourceTasks as never,
    commitments: whatNextCommitments,
    now: whatNextNow,
    workStartMins: whatNextWorkStartMins,
    workEndMins: whatNextWorkEndMins,
    workDays: Array.isArray(settings?.work_days) ? settings.work_days : [1, 2, 3, 4, 5],
    jobNameById: Object.fromEntries(jobs.map((job: any) => [job.id, job.name ?? null])),
  });

  // The same live waits the Waiting screen and dokkit_waiting_on use. A wait
  // closed by real evidence is already out of this list before Today reads it.
  let waitingOn = null;
  try {
    waitingOn = await loadWaitingOn(auth.userId, { today: day, timeZone });
  } catch (error) {
    console.error('[claude-day] waiting read failed', error instanceof Error ? error.message : error);
  }

  return NextResponse.json({
    whatNext,
    waitingOn,
    schemaVersion: 1,
    authority: 'read_only',
    day,
    timeZone,
    generatedAt: contextCapturedAt,
    universalContext,
    operationalAssessment: operationalReasoning.operationalAssessment,
    operationalReasoning,
    capacity,
    dayPlan,
    periods,
    commitments,
    travel,
    openWork,
    jobs: jobsSummary,
    writeContract: { scope: 'capture_and_confirmed_scoped_writes', captureReviewRequired: true, proposalShape: 'CaptureProposalItem[]', commitAuthority: 'commitCaptureProposals', directConfirmedWrites: 'separate_scoped_tools', directWriteConfirmationRequired: true, autonomousMutation: false },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

async function supabaseQueryTasks(userId: string) {
  return supabaseAdmin.from('tasks')
    .select('id,text,original_input,status,source,estimate_mins,logged_mins,surface_date,due_date,intended_time,time_role,trigger_condition,job_id,location_text,order_index,created_at,updated_at,started_at,due_today')
    .eq('user_id', userId).neq('status', 'done').order('order_index', { ascending: true });
}
async function supabaseQueryMeetings(userId: string, start: string, end: string, day: string) {
  return supabaseAdmin.from('meetings')
    .select('id,text,kind,status,duration_mins,start_time,planned_date,source,job_id,location_text')
    .eq('user_id', userId).or('and(start_time.gte.' + start + ',start_time.lt.' + end + '),and(start_time.is.null,planned_date.eq.' + day + ')');
}
async function supabaseQueryEvents(userId: string, start: string, end: string) {
  return supabaseAdmin.from('calendar_events')
    .select('id,title,start_at,end_at,all_day,location,status')
    .eq('user_id', userId).neq('status', 'cancelled')
    .lt('start_at', end).gt('end_at', start);
}
async function supabaseQueryJobs(userId: string) {
  return supabaseAdmin.from('jobs').select('id,name,location_text,scheduled_date').eq('user_id', userId);
}
async function supabaseQueryTravelTrip(userId: string, day: string, useTripLocalToday: boolean) {
  const { data, error } = await supabaseAdmin.from('trips')
    .select('id,name,intent,time_zone,start_date,end_date')
    .eq('user_id', userId)
    .lte('start_date', useTripLocalToday ? calendarDateOffset(day, 2) : day)
    .gte('end_date', useTripLocalToday ? calendarDateOffset(day, -2) : day)
    .order('start_date', { ascending: false })
    .limit(10);
  if (error) return { data: null, error };
  const active = (data ?? []).map((candidate) => {
    const timeZone = candidate.time_zone || 'UTC';
    const localDate = useTripLocalToday
      ? localDateStrInTimeZone(new Date(), timeZone)
      : day;
    return { ...candidate, local_date: localDate };
  }).find((candidate) =>
    candidate.local_date >= candidate.start_date && candidate.local_date <= candidate.end_date
  );
  return { data: active ?? null, error: null };
}
