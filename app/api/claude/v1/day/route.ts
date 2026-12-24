import { NextRequest, NextResponse } from 'next/server';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getTaskReadiness, taskReadinessMap } from '@/lib/taskReadiness';
import { deriveTodayCapacity, isTaskDemandForDay } from '@/lib/today/dayCapacity';
import { buildWhatNext } from '@/lib/intelligence/dayIntelligence';
import { fetchNextTaskRules, type NextTaskRule } from '@/lib/nextTaskRules';
import { loadWaitingOn } from '@/lib/intelligence/waitingOnServer';
import { projectOpenWaitsForDay } from '@/lib/surfaces/agreement';
import { DAY_SEGMENTS, inferredDayPartMinute, taskMinute } from '@/lib/today/dayObject';
import { deriveDayTravelProjection } from '@/lib/today/dayTravelProjection';
import { resolveTodayTravelWindow } from '@/lib/today/travelRegime';
import type { Task } from '@/lib/taskTypes';
import { buildMultiDayAllocation } from '@/lib/thinking/v3/multiDay';
import { buildRuntimeObservations } from '@/lib/thinking/runtimeObservations';
import { computeAvailability, buildDayCommitments } from '@/lib/calendar/planning';
import { deriveTravelDayCommitments } from '@/lib/today/travelDayCommitments';
import { profileFromSettings } from '@/lib/userProfile';
import { listTravelDisruptions } from '@/lib/travel/travelDisruptionOperations';
import {
  assertCompleteWorkspaceContext,
  buildWorkspaceContextSnapshot,
  loadWorkspaceContext,
  WorkspaceContextError,
} from '@/lib/context/workspaceContext';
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

export async function GET(request: NextRequest) {
  const auth = await authenticateClaudeRequest(request, 'today:read');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const requestedDay = request.nextUrl.searchParams.get('date');
  const requestedTimeZone = request.nextUrl.searchParams.get('timeZone');
  const requestNow = new Date();
  let workspace;
  try {
    workspace = await loadWorkspaceContext({
      userId: auth.userId,
      scope: 'day',
      day: requestedDay,
      timeZone: requestedTimeZone || null,
      now: requestNow,
      horizonDays: 14,
      includeFuture: true,
      includeDurationHistory: true,
      maxTasks: 1000,
      maxJobs: 1000,
      maxMeetings: 1000,
      maxEvents: 1000,
      maxTrips: 1000,
      maxTripDays: 1000,
      maxActivities: 1000,
      maxDurationHistory: 250,
    });
  } catch (error) {
    if (error instanceof WorkspaceContextError) {
      if (error.code === 'invalid_time_zone' || error.code === 'invalid_day') {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      const message = error.domain === 'settings'
        ? error.message
        : error.message === 'Could not read the travel day.' || error.message === 'Could not read the travel stops.'
          ? error.message
          : 'Could not read the day ledger.';
      console.error('[claude-day] context read failed', error.domain ?? 'context', error.message);
      return NextResponse.json({ error: message }, { status: 500 });
    }
    throw error;
  }
  assertCompleteWorkspaceContext(workspace, ['tasks', 'jobs', 'meetings', 'calendar', 'travel']);

  const timeZone = workspace.timeZone;
  const now = requestNow;
  const localNow = workspace.localNow;
  const today = workspace.today;
  const day = workspace.day;
  const basePlannerTasks = workspace.records.tasks;
  // A linked blocker may be done, or may sit outside the open task query.
  // Read its status explicitly so the shared readiness rule can settle it.
  const blockerIds = Array.from(new Set(
    basePlannerTasks
      .map((task) => (typeof task.depends_on_task_id === 'string' ? task.depends_on_task_id.trim() : ''))
      .filter((id) => Boolean(id)),
  ));
  const readinessLookup = taskReadinessMap(basePlannerTasks);
  if (blockerIds.length > 0) {
    try {
      const { data: blockerRows, error: blockerError } = await supabaseAdmin
        .from('tasks')
        .select('id,text,status')
        .eq('user_id', auth.userId)
        .in('id', blockerIds);
      if (!blockerError) {
        for (const blocker of (blockerRows ?? []) as Array<{ id: string; text?: string | null; status?: string | null }>) {
          readinessLookup.set(blocker.id, blocker);
        }
      }
    } catch (error) {
      console.warn('[claude-day] blocker read failed', error instanceof Error ? error.message : error);
    }
  }
  const plannerSourceTasks = basePlannerTasks.map((task) => {
    const readiness = getTaskReadiness(task, { tasksById: readinessLookup });
    return readiness.dependsOnTaskId
      ? { ...task, depends_on_task_id: readiness.dependsOnTaskId, depends_on_ready: readiness.dependencyMet === true }
      : task;
  });
  const taskReadinessById = new Map(
    plannerSourceTasks.map((task) => [task.id, getTaskReadiness(task, { tasksById: readinessLookup })]),
  );
  const tasks = plannerSourceTasks.filter((task) => !task.surface_date || task.surface_date.slice(0, 10) <= day);
  const meetings: any[] = workspace.records.meetings.filter((meeting) => meeting.source !== 'outlook' && !['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled'));
  const events: any[] = workspace.records.calendarEvents.filter((event) => event.status !== 'cancelled');
  const jobs = workspace.records.jobs;
  const settings = workspace.records.settings;
  const canReadTravelDetails = auth.scopes.includes('travel:read');
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const durationHistory = workspace.records.durationHistory;
  const futurePlanningUnavailable = workspace.issues.some((issue) =>
    issue.domain === 'futureMeetings' || issue.domain === 'futureCalendar' || issue.domain === 'futureTravel',
  );

  // Travel is the canonical trip-day presence record. It stays separate from
  // meetings/calendar commitments and never creates or schedules tasks.
  const trip = workspace.records.activeTrip;
  const travelDay = workspace.records.activeTravelDay as {
    id: string;
    date: string;
    day_start: string | null;
    day_end: string | null;
    arrival_time: string | null;
    departure_time: string | null;
    drive_from_base_mins: number | null;
  } | null;
  const travelStops = workspace.records.activeTravelStops as DayTravelStop[];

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
      getTaskReadiness(task, { tasksById: readinessLookup }).ready &&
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
      depends_on_task_id: task.depends_on_task_id ?? null,
      depends_on_ready: task.depends_on_ready,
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
    const futureMeetingRows = workspace.records.futureMeetings.filter((meeting: any) => !['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled'));
    const futureEventRows: any[] = workspace.records.futureCalendarEvents;
    const futureTrips: any[] = workspace.records.futureTrips;
    const futureTripDays: any[] = workspace.records.futureTripDays;
    const futureActivities: any[] = workspace.records.futureActivities;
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
          if (!getTaskReadiness(task, { tasksById: readinessLookup }).ready) return false;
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
      const dayActivities: any[] = futureActivities.filter((activity: any) =>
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
    const readiness = taskReadinessById.get(task.id) ?? getTaskReadiness(task, { tasksById: readinessLookup });
    const dependsOnTaskId = readiness.dependsOnTaskId;
    const blockingTaskTitle = readiness.blockingTaskTitle;
    const blocked = readiness.blocked;
    const ready = readiness.ready;
    const blockedBy = readiness.blockedBy;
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
    const placementState = readiness.blocked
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
      triggerCondition: task.trigger_condition ?? null,
      dependsOnTaskId,
      blockingTaskTitle,
      blocked,
      ready,
      blockedBy,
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

  const constraints = openWork
    .filter((task) => task.blocked || task.timeRole === 'conditional' || (typeof task.triggerCondition === 'string' && task.triggerCondition.trim().length > 0))
    .map((task) => ({
      id: task.id,
      title: task.title,
      triggerCondition: task.triggerCondition,
      timeRole: task.timeRole,
      status: task.status,
      surfaceDate: task.surfaceDate,
      job: task.job,
      dependsOnTaskId: task.dependsOnTaskId,
      blockingTaskTitle: task.blockingTaskTitle,
      blocked: task.blocked,
      ready: task.ready,
      blockedBy: task.blockedBy,
    }));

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
  const universalContext = buildWorkspaceContextSnapshot(workspace, {
    surface: 'claude.read_day',
    travelDetails: canReadTravelDetails,
    travelProjection,
    maxItems: 300,
    capturedAt: contextCapturedAt,
    evidence: travelDisruptions.map((disruption) => ({
      id: String(disruption.id),
      kind: 'observation' as const,
      source: 'travel.disruption',
      sourceId: String(disruption.id),
      observedAt: typeof disruption.observedAt === 'string' ? disruption.observedAt : contextCapturedAt,
      confidence: 'medium' as const,
      scope: 'day' as const,
      subjectId: typeof disruption.activityId === 'string' ? disruption.activityId : null,
      summary: 'Active travel disruption: ' + String(disruption.title ?? 'Unnamed disruption'),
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

  // The same live waits the Waiting screen and dokkit_waiting_on use. A wait
  // closed by real evidence is already out of this list before Today reads it.
  let waitingOn = null;
  try {
    waitingOn = projectOpenWaitsForDay(
      await loadWaitingOn(auth.userId, { today: day, timeZone, workspaceContext: workspace }),
      workspace.records.tasks as Array<{ id: string; status: string }>,
    );
  } catch (error) {
    console.error('[claude-day] waiting read failed', error instanceof Error ? error.message : error);
  }
  const waitBlockedReasons: Record<string, string> = {};
  for (const item of waitingOn?.items ?? []) {
    if (item.sourceType !== 'task' || !item.sourceId) continue;
    const who = item.waitingOn?.trim();
    waitBlockedReasons[item.sourceId] = who ? `Waiting on ${who}` : 'Waiting on someone or something';
  }

  // The owner's saved work-order rules are read even when Today is closed, so
  // the day read and MCP pick the same next task as the app.
  let nextTaskRules: NextTaskRule[] = [];
  try {
    nextTaskRules = await fetchNextTaskRules(supabaseAdmin, auth.userId);
  } catch (error) {
    console.warn('[claude-day] order rule read failed', error instanceof Error ? error.message : error);
  }

  // Shared what-next line. MCP reads inherit it, so the agent and the screen
  // give the same pick, same skip reasons and same blockers.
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
    rules: nextTaskRules,
    now: whatNextNow,
    workStartMins: whatNextWorkStartMins,
    workEndMins: whatNextWorkEndMins,
    workDays: Array.isArray(settings?.work_days) ? settings.work_days : [1, 2, 3, 4, 5],
    jobNameById: Object.fromEntries(jobs.map((job: any) => [job.id, job.name ?? null])),
    blockedTaskIds: Object.keys(waitBlockedReasons),
    blockedReasons: waitBlockedReasons,
  });

  return NextResponse.json({
    whatNext,
    waitingOn,
    constraints,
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
