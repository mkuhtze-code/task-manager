/**
 * One bounded, owner-scoped workspace context provider for server intelligence.
 *
 * The provider owns the shared read of Tasks, Jobs, Meetings, Calendar, Travel,
 * work settings and optional evidence. Engines project what they need from this
 * one context instead of issuing their own partial queries. It never writes.
 *
 * Missing or partial context is explicit: core read failures throw
 * `WorkspaceContextError`, non-core failures are recorded as issues and make
 * `status: 'partial'`, and `assertCompleteWorkspaceContext()` fails loudly when
 * a caller requires a domain that is unavailable or incomplete.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchDurationHistory } from '@/lib/thinking/loadDurationHistory';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import { buildUniversalContextSnapshot, type UniversalContextEvidence, type UniversalContextSnapshot } from '@/lib/cpu/context/contract';
import { calendarDateOffset, localDateStrInTimeZone } from '@/lib/travelContext';
import { jobCodesFromName, type CaptureGraphContext } from '@/lib/capture/resolve';

type DbClient = Pick<SupabaseClient, 'from'>;

export type WorkspaceContextScope = 'base' | 'day' | 'lookahead';

export type WorkspaceContextDomain =
  | 'settings'
  | 'tasks'
  | 'jobs'
  | 'meetings'
  | 'calendar'
  | 'travel'
  | 'savedPlaces'
  | 'futureMeetings'
  | 'futureCalendar'
  | 'futureTravel'
  | 'waiting';

export type WorkspaceContextIssue = {
  domain: WorkspaceContextDomain;
  message: string;
  source: string | null;
};

export type WorkspaceContextDomainState = {
  availability: 'available' | 'partial' | 'unavailable';
  source: string;
  note: string | null;
};

export type WorkspaceSettingsRecord = Record<string, any>;
export type WorkspaceTaskRecord = Record<string, any>;
export type WorkspaceJobRecord = Record<string, any>;
export type WorkspaceMeetingRecord = Record<string, any>;
export type WorkspaceCalendarRecord = Record<string, any>;
export type WorkspaceTripRecord = Record<string, any>;
export type WorkspaceTripDayRecord = Record<string, any>;
export type WorkspaceActivityRecord = Record<string, any>;
export type WorkspaceSavedPlaceRecord = Record<string, any>;
export type WorkspaceWaitingRecord = Record<string, any>;
export type WorkspaceTaskOfferRecord = Record<string, any>;
export type WorkspaceTeamAssignmentRecord = Record<string, any>;
export type WorkspaceInboundMessageRecord = Record<string, any>;

export type WorkspaceContextRecords = {
  settings: WorkspaceSettingsRecord | null;
  tasks: WorkspaceTaskRecord[];
  jobs: WorkspaceJobRecord[];
  /** Current-day meetings in `day` scope; all loaded meetings in `lookahead` scope. */
  meetings: WorkspaceMeetingRecord[];
  calendarEvents: WorkspaceCalendarRecord[];
  /** Focused task fetched by id when requested (for reschedule). */
  focusTask: WorkspaceTaskRecord | null;
  /** Active trip for `day` scope; null in other scopes. */
  activeTrip: WorkspaceTripRecord | null;
  activeTravelDay: WorkspaceTripDayRecord | null;
  activeTravelStops: WorkspaceActivityRecord[];
  /** Future-horizon rows in `day` scope; lookahead rows in `lookahead` scope. */
  futureMeetings: WorkspaceMeetingRecord[];
  futureCalendarEvents: WorkspaceCalendarRecord[];
  trips: WorkspaceTripRecord[];
  futureTrips: WorkspaceTripRecord[];
  tripDays: WorkspaceTripDayRecord[];
  futureTripDays: WorkspaceTripDayRecord[];
  activities: WorkspaceActivityRecord[];
  futureActivities: WorkspaceActivityRecord[];
  durationHistory: HistoricalTask[];
  savedPlaces: WorkspaceSavedPlaceRecord[];
  /** Waiting reconciliation inputs: recorded waits and their real team/email evidence. */
  waitingItems: WorkspaceWaitingRecord[];
  taskOffers: WorkspaceTaskOfferRecord[];
  teamAssignments: WorkspaceTeamAssignmentRecord[];
  inboundMessages: WorkspaceInboundMessageRecord[];
};

export type WorkspaceContext = {
  schemaVersion: 1;
  provider: 'server.workspace_context';
  userId: string;
  scope: WorkspaceContextScope;
  day: string;
  today: string;
  timeZone: string;
  timeZoneSource: 'request' | 'workspace' | 'workspace_default' | 'UTC_fallback';
  nowIso: string;
  capturedAt: string;
  status: 'available' | 'partial';
  freshness: {
    capturedAt: string;
    asOf: string;
  };
  localNow: {
    year: string;
    month: string;
    day: string;
    hour: string;
    minute: string;
  };
  domains: Record<WorkspaceContextDomain, WorkspaceContextDomainState>;
  issues: WorkspaceContextIssue[];
  records: WorkspaceContextRecords;
};

export type WorkspaceContextRequest = {
  userId: string;
  scope?: WorkspaceContextScope;
  day?: string | null;
  timeZone?: string | null;
  now?: Date;
  horizonDays?: number;
  maxTasks?: number;
  maxJobs?: number;
  maxMeetings?: number;
  maxEvents?: number;
  maxTrips?: number;
  maxTripDays?: number;
  maxActivities?: number;
  maxDurationHistory?: number;
  maxSavedPlaces?: number;
  includeFuture?: boolean;
  includeDurationHistory?: boolean;
  includeSavedPlaces?: boolean;
  focusTaskId?: string;
  /** Match `workspaceTimeZone`: invalid saved timezone falls back to UTC. */
  strictWorkspaceTimeZone?: boolean;
  /** Preserve callers that never ordered the open-task query (Capture graph). */
  orderTasks?: boolean;
};

export type WorkspaceContextErrorCode =
  | 'invalid_time_zone'
  | 'invalid_day'
  | 'context_unavailable';

export class WorkspaceContextError extends Error {
  code: WorkspaceContextErrorCode;
  domain: WorkspaceContextDomain | null;
  causeValue: unknown;

  constructor(
    code: WorkspaceContextErrorCode,
    message: string,
    options: { domain?: WorkspaceContextDomain | null; cause?: unknown } = {},
  ) {
    super(message);
    this.name = 'WorkspaceContextError';
    this.code = code;
    this.domain = options.domain ?? null;
    this.causeValue = options.cause;
  }
}

type QueryResult = {
  data?: any[] | any | null;
  error?: { message?: string; code?: string } | null;
};

const SETTINGS_COLUMNS = 'timezone,work_start,work_end,work_days,role,work_type,carry_style,day_shape,soft_cost_scale,same_day_protection,jobs_emphasis,travel_emphasis,meetings_emphasis,onboarding_answers';
const TASK_COLUMNS = 'id,text,original_input,status,source,estimate_mins,logged_mins,surface_date,due_date,intended_time,time_role,trigger_condition,depends_on_task_id,job_id,location_text,order_index,created_at,updated_at,started_at,due_today,requires_visit,drive_mins_to_next,lat,lng,route_polyline,info,priority,completed_at';
const JOB_COLUMNS = 'id,name,client,location_text,scheduled_date,status';
const MEETING_COLUMNS = 'id,text,kind,status,duration_mins,start_time,planned_date,source,job_id,location_text';
const CALENDAR_COLUMNS = 'id,title,start_at,end_at,all_day,location,status';
const TRIP_COLUMNS = 'id,name,intent,time_zone,start_date,end_date';
const TRAVEL_DAY_COLUMNS = 'id,date,day_start,day_end,arrival_time,departure_time,drive_from_base_mins';
const ACTIVITY_COLUMNS = 'id,text,status,stop_kind,presence,estimate_mins,job_id,activity_type,location_text,time_type,fixed_time,drive_mins_to_next,order_index';
const WAITING_COLUMNS = 'id,title,kind,waiting_on,since_date,follow_up_on,follow_up_default,note,source_type,source_id,follow_up_task_id,resolved_at,created_at,closed_at,closed_reason,closed_evidence,outcome,outcome_at,ask_window_seen_at,ask_window_confirmed_at,updated_at';
const TASK_OFFER_COLUMNS = 'id,title,status,target_user_id,resulting_task_id,job_id,created_at,resolved_at';
const TEAM_ASSIGNMENT_COLUMNS = 'id,kind,source_id,title,target_user_id,status,created_at';
const INBOUND_MESSAGE_COLUMNS = 'id,from_address,subject,body_text,received_at,status';

function domainState(
  availability: WorkspaceContextDomainState['availability'],
  source: string,
  note: string | null = null,
): WorkspaceContextDomainState {
  return { availability, source, note };
}

function errorMessage(result: QueryResult | null | undefined): string {
  return result?.error?.message ?? 'Unknown read error.';
}

function rowsOf<T = any>(result: QueryResult | null | undefined): T[] {
  return Array.isArray(result?.data) ? result.data as T[] : [];
}

function limitIfSupported(query: any, limit: number): any {
  return typeof query?.limit === 'function' ? query.limit(limit) : query;
}

function validDay(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function datePartsInTimeZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>;
}

/** Convert a workspace wall-clock boundary to an actual UTC instant, including DST. */
export function zonedWorkspaceBoundary(day: string, time: string, timeZone: string): Date {
  const target = new Date(day + 'T' + time + ':00Z');
  let guess = target.getTime();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const p = datePartsInTimeZone(new Date(guess), timeZone);
    const represented = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    guess += target.getTime() - represented;
  }
  return new Date(guess);
}

function localDateForTrip(useTripLocalToday: boolean, day: string, timeZone: string | null | undefined): string {
  const zone = timeZone || 'UTC';
  return useTripLocalToday ? localDateStrInTimeZone(new Date(), zone) : day;
}

async function resolveSettingsAndDate(input: WorkspaceContextRequest, db: DbClient) {
  const settingsResult = await db
    .from('user_settings')
    .select(SETTINGS_COLUMNS)
    .eq('user_id', input.userId)
    .maybeSingle() as QueryResult;

  if (settingsResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read workspace settings.', {
      domain: 'settings',
      cause: settingsResult.error,
    });
  }
  const settings = (settingsResult.data ?? null) as WorkspaceSettingsRecord | null;
  const requestedZone = typeof input.timeZone === 'string' && input.timeZone.trim()
    ? input.timeZone.trim()
    : null;
  if (requestedZone && !validTimeZone(requestedZone)) {
    throw new WorkspaceContextError('invalid_time_zone', 'timeZone must be a valid IANA time-zone name.');
  }
  const savedZone = typeof settings?.timezone === 'string' && settings.timezone.trim()
    ? settings.timezone.trim()
    : null;
  // Dokkit is a New Zealand workspace. When no saved timezone exists, use
  // Pacific/Auckland rather than UTC so local dates and day boundaries match
  // the owner's actual day.
  const defaultZone = 'Pacific/Auckland';
  let timeZone = requestedZone ?? savedZone ?? defaultZone;
  let timeZoneSource: WorkspaceContext['timeZoneSource'] =
    requestedZone ? 'request' : savedZone ? 'workspace' : 'workspace_default';
  if (!requestedZone && savedZone && !validTimeZone(savedZone)) {
    if (input.strictWorkspaceTimeZone === false) {
      timeZone = defaultZone;
      timeZoneSource = 'workspace_default';
    } else {
      throw new WorkspaceContextError('invalid_time_zone', 'timeZone must be a valid IANA time-zone name.');
    }
  }
  if (!validTimeZone(timeZone)) {
    throw new WorkspaceContextError('invalid_time_zone', 'timeZone must be a valid IANA time-zone name.');
  }

  const now = input.now ?? new Date();
  const nowParts = datePartsInTimeZone(now, timeZone);
  const today = `${nowParts.year}-${nowParts.month}-${nowParts.day}`;
  const day = input.day ?? today;
  if (!validDay(day)) {
    throw new WorkspaceContextError('invalid_day', 'date must be YYYY-MM-DD.');
  }
  return { settings, timeZone, timeZoneSource, day, today, now, nowParts };
}

function domainMap(scope: WorkspaceContextScope, issues: WorkspaceContextIssue[]): Record<WorkspaceContextDomain, WorkspaceContextDomainState> {
  const issueDomains = new Set(issues.map((issue) => issue.domain));
  const state = (domain: WorkspaceContextDomain, loaded: boolean, source: string): WorkspaceContextDomainState => {
    if (!loaded) return domainState('unavailable', source, 'Not loaded for this workspace context scope.');
    if (issueDomains.has(domain)) return domainState('partial', source, 'A bounded source read was unavailable.');
    return domainState('available', source, null);
  };
  return {
    settings: state('settings', true, 'workspace_context.settings'),
    tasks: state('tasks', true, 'workspace_context.tasks'),
    jobs: state('jobs', true, 'workspace_context.jobs'),
    meetings: state('meetings', scope !== 'base', 'workspace_context.meetings'),
    calendar: state('calendar', scope !== 'base', 'workspace_context.calendar'),
    travel: state('travel', scope !== 'base', 'workspace_context.travel'),
    savedPlaces: state('savedPlaces', true, 'workspace_context.saved_places'),
    futureMeetings: state('futureMeetings', scope === 'day', 'workspace_context.future_meetings'),
    futureCalendar: state('futureCalendar', scope === 'day', 'workspace_context.future_calendar'),
    futureTravel: state('futureTravel', scope !== 'base', 'workspace_context.future_travel'),
    waiting: state('waiting', true, 'workspace_context.waiting'),
  };
}

function emptyRecords(settings: WorkspaceSettingsRecord | null): WorkspaceContextRecords {
  return {
    settings,
    tasks: [],
    jobs: [],
    meetings: [],
    calendarEvents: [],
    focusTask: null,
    activeTrip: null,
    activeTravelDay: null,
    activeTravelStops: [],
    futureMeetings: [],
    futureCalendarEvents: [],
    trips: [],
    futureTrips: [],
    tripDays: [],
    futureTripDays: [],
    activities: [],
    futureActivities: [],
    durationHistory: [],
    savedPlaces: [],
    waitingItems: [],
    taskOffers: [],
    teamAssignments: [],
    inboundMessages: [],
  };
}

async function loadBaseRecords(
  input: WorkspaceContextRequest,
  db: DbClient,
  records: WorkspaceContextRecords,
  issues: WorkspaceContextIssue[],
) {
  const maxTasks = Math.max(1, Math.floor(input.maxTasks ?? 1000));
  const maxJobs = Math.max(1, Math.floor(input.maxJobs ?? 1000));
  const maxSavedPlaces = Math.max(1, Math.floor(input.maxSavedPlaces ?? 1000));
  let tasksQuery = db.from('tasks')
    .select(TASK_COLUMNS)
    .eq('user_id', input.userId)
    .neq('status', 'done');
  if (input.orderTasks !== false) tasksQuery = tasksQuery.order('order_index', { ascending: true });
  tasksQuery = limitIfSupported(tasksQuery, maxTasks);
  const jobsQuery = limitIfSupported(
    db.from('jobs').select(JOB_COLUMNS).eq('user_id', input.userId),
    maxJobs,
  );
  const focusQuery = input.focusTaskId
    ? db.from('tasks').select('*').eq('id', input.focusTaskId).eq('user_id', input.userId).maybeSingle()
    : Promise.resolve({ data: null, error: null });
  const savedQuery = input.includeSavedPlaces
    ? limitIfSupported(
        db.from('saved_places').select('id,name,keywords').eq('user_id', input.userId),
        maxSavedPlaces,
      )
    : Promise.resolve({ data: [], error: null });

  const [tasksResult, jobsResult, focusResult, savedResult] = await Promise.all([
    tasksQuery, jobsQuery, focusQuery, savedQuery,
  ]) as QueryResult[];

  if (tasksResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read tasks for this workspace.', {
      domain: 'tasks', cause: tasksResult.error,
    });
  }
  if (jobsResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read jobs for this workspace.', {
      domain: 'jobs', cause: jobsResult.error,
    });
  }
  if (focusResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read the task for this workspace.', {
      domain: 'tasks', cause: focusResult.error,
    });
  }
  records.tasks = rowsOf(tasksResult);
  records.jobs = rowsOf(jobsResult);
  records.focusTask = (focusResult.data ?? null) as WorkspaceTaskRecord | null;
  const waitingQuery = (table: string, columns: string, ownerColumn: string, orderColumn: string, limit: number) => {
    let query: any = db.from(table).select(columns).eq(ownerColumn, input.userId);
    query = typeof query?.order === 'function' ? query.order(orderColumn, { ascending: false }) : query;
    return limitIfSupported(query, limit);
  };
  const [waitingResult, offersResult, assignmentsResult, repliesResult] = await Promise.all([
    waitingQuery('waiting_items', WAITING_COLUMNS, 'user_id', 'updated_at', 200),
    waitingQuery('task_offers', TASK_OFFER_COLUMNS, 'created_by', 'created_at', 100),
    waitingQuery('team_work_assignments', TEAM_ASSIGNMENT_COLUMNS, 'created_by', 'created_at', 100),
    waitingQuery('inbound_messages', INBOUND_MESSAGE_COLUMNS, 'user_id', 'received_at', 100),
  ]) as QueryResult[];
  const waitingFailed: string[] = [];
  if (waitingResult.error) {
    records.waitingItems = [];
    waitingFailed.push('waits');
  } else records.waitingItems = rowsOf(waitingResult);
  if (offersResult.error) {
    records.taskOffers = [];
    waitingFailed.push('task offers');
  } else records.taskOffers = rowsOf(offersResult);
  if (assignmentsResult.error) {
    records.teamAssignments = [];
    waitingFailed.push('team assignments');
  } else records.teamAssignments = rowsOf(assignmentsResult);
  if (repliesResult.error) {
    records.inboundMessages = [];
    waitingFailed.push('inbound messages');
  } else records.inboundMessages = rowsOf(repliesResult);
  if (waitingFailed.length > 0) {
    issues.push({
      domain: 'waiting',
      message: 'Could not read waiting evidence: ' + waitingFailed.join(', ') + '.',
      source: 'waiting_items,task_offers,team_work_assignments,inbound_messages',
    });
  }
  if (savedResult.error) {
    issues.push({
      domain: 'savedPlaces',
      message: 'Could not read saved places: ' + errorMessage(savedResult),
      source: 'saved_places',
    });
    records.savedPlaces = [];
  } else {
    records.savedPlaces = rowsOf(savedResult);
  }
}

async function activeTripFor(
  userId: string,
  day: string,
  requestedDayProvided: boolean,
  db: DbClient,
): Promise<WorkspaceTripRecord | null> {
  const { data, error } = await db.from('trips')
    .select(TRIP_COLUMNS)
    .eq('user_id', userId)
    .lte('start_date', requestedDayProvided ? day : calendarDateOffset(day, 2))
    .gte('end_date', requestedDayProvided ? day : calendarDateOffset(day, -2))
    .order('start_date', { ascending: false })
    .limit(10) as QueryResult;
  if (error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read the day ledger.', {
      domain: 'travel', cause: error,
    });
  }
  const active = rowsOf({ data }).map((candidate) => {
    const zone = candidate.time_zone || 'UTC';
    const localDate = localDateForTrip(!requestedDayProvided, day, zone);
    return { ...candidate, local_date: localDate };
  }).find((candidate) =>
    candidate.local_date >= candidate.start_date && candidate.local_date <= candidate.end_date,
  );
  return active ?? null;
}

async function loadDayRecords(
  input: WorkspaceContextRequest,
  db: DbClient,
  records: WorkspaceContextRecords,
  issues: WorkspaceContextIssue[],
  resolved: Awaited<ReturnType<typeof resolveSettingsAndDate>>,
) {
  const userId = input.userId;
  const { day, timeZone } = resolved;
  const includeFuture = input.includeFuture !== false;
  const horizonDays = includeFuture ? Math.max(0, Math.min(31, Math.floor(input.horizonDays ?? 14))) : 0;
  const requestedDayProvided = Boolean(input.day);
  const dayStart = zonedWorkspaceBoundary(day, '00:00', timeZone);
  const nextDayLabel = calendarDateOffset(day, 1);
  const dayEnd = zonedWorkspaceBoundary(nextDayLabel, '00:00', timeZone);
  const horizonEndLabel = calendarDateOffset(day, horizonDays);
  const horizonEnd = zonedWorkspaceBoundary(horizonEndLabel, '00:00', timeZone);
  const maxMeetings = Math.max(1, Math.floor(input.maxMeetings ?? 1000));
  const maxEvents = Math.max(1, Math.floor(input.maxEvents ?? 1000));
  const maxTrips = Math.max(1, Math.floor(input.maxTrips ?? 1000));
  const maxTripDays = Math.max(1, Math.floor(input.maxTripDays ?? 1000));
  const maxActivities = Math.max(1, Math.floor(input.maxActivities ?? 1000));

  const meetingsQuery = db.from('meetings')
    .select(MEETING_COLUMNS)
    .eq('user_id', userId)
    .or('and(start_time.gte.' + dayStart.toISOString() + ',start_time.lt.' + dayEnd.toISOString() + '),and(start_time.is.null,planned_date.eq.' + day + ')')
    .limit(maxMeetings);
  const eventsQuery = db.from('calendar_events')
    .select(CALENDAR_COLUMNS)
    .eq('user_id', userId)
    .neq('status', 'cancelled')
    .lt('start_at', dayEnd.toISOString())
    .gt('end_at', dayStart.toISOString())
    .limit(maxEvents);
  const futureMeetingsQuery = includeFuture
    ? db.from('meetings')
      .select(MEETING_COLUMNS)
      .eq('user_id', userId)
      .gte('start_time', dayEnd.toISOString())
      .lt('start_time', horizonEnd.toISOString())
      .neq('source', 'outlook')
      .limit(maxMeetings)
    : Promise.resolve({ data: [], error: null });
  const futureEventsQuery = includeFuture
    ? db.from('calendar_events')
      .select(CALENDAR_COLUMNS)
      .eq('user_id', userId)
      .neq('status', 'cancelled')
      .lt('start_at', horizonEnd.toISOString())
      .gt('end_at', dayEnd.toISOString())
      .limit(maxEvents)
    : Promise.resolve({ data: [], error: null });
  const futureTripsQuery = includeFuture
    ? db.from('trips')
      .select('id,name,start_date,end_date,intent')
      .eq('user_id', userId)
      .lte('start_date', horizonEndLabel)
      .gte('end_date', nextDayLabel)
      .limit(maxTrips)
    : Promise.resolve({ data: [], error: null });
  const activeTripPromise = activeTripFor(userId, day, requestedDayProvided, db);
  const durationPromise = input.includeDurationHistory
    ? fetchDurationHistory(db as unknown as SupabaseClient, userId, Math.max(1, Math.floor(input.maxDurationHistory ?? 250)))
    : Promise.resolve([] as HistoricalTask[]);

  const [meetingsResult, eventsResult, futureMeetingsResult, futureEventsResult, futureTripsResult, activeTrip, durationHistory] = await Promise.all([
    meetingsQuery, eventsQuery, futureMeetingsQuery, futureEventsQuery, futureTripsQuery, activeTripPromise, durationPromise,
  ]) as [QueryResult, QueryResult, QueryResult, QueryResult, QueryResult, WorkspaceTripRecord | null, HistoricalTask[]];

  if (meetingsResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read the day ledger.', {
      domain: 'meetings', cause: meetingsResult.error,
    });
  }
  if (eventsResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read the day ledger.', {
      domain: 'calendar', cause: eventsResult.error,
    });
  }
  records.meetings = rowsOf(meetingsResult);
  records.calendarEvents = rowsOf(eventsResult);
  records.activeTrip = activeTrip;
  records.trips = activeTrip ? [activeTrip] : [];
  records.durationHistory = durationHistory;

  if (futureMeetingsResult.error) {
    issues.push({
      domain: 'futureMeetings',
      message: 'Future meetings could not be read: ' + errorMessage(futureMeetingsResult),
      source: 'meetings',
    });
  } else {
    records.futureMeetings = rowsOf(futureMeetingsResult);
  }
  if (futureEventsResult.error) {
    issues.push({
      domain: 'futureCalendar',
      message: 'Future calendar commitments could not be read: ' + errorMessage(futureEventsResult),
      source: 'calendar_events',
    });
  } else {
    records.futureCalendarEvents = rowsOf(futureEventsResult);
  }
  let futureTrips: WorkspaceTripRecord[] = [];
  if (futureTripsResult.error) {
    issues.push({
      domain: 'futureTravel',
      message: 'Future trips could not be read: ' + errorMessage(futureTripsResult),
      source: 'trips',
    });
  } else {
    futureTrips = rowsOf(futureTripsResult);
    records.futureTrips = futureTrips;
    records.trips = [...records.trips, ...futureTrips];
  }
  const futureTripIds = [...new Set(futureTrips.map((item) => item.id).filter(Boolean))];
  if (includeFuture && futureTripIds.length > 0) {
    const tripDaysResult = await db.from('trip_days')
      .select('id,trip_id,date')
      .in('trip_id', futureTripIds)
      .gte('date', nextDayLabel)
      .lt('date', horizonEndLabel)
      .limit(maxTripDays) as QueryResult;
    if (tripDaysResult.error) {
      issues.push({
        domain: 'futureTravel',
        message: 'Future trip days could not be read: ' + errorMessage(tripDaysResult),
        source: 'trip_days',
      });
    } else {
      records.futureTripDays = rowsOf(tripDaysResult);
      const futureTripDayIds = records.futureTripDays.map((item) => item.id).filter(Boolean);
      if (futureTripDayIds.length > 0) {
        const activitiesResult = await db.from('activities')
          .select(ACTIVITY_COLUMNS)
          .eq('user_id', userId)
          .in('trip_day_id', futureTripDayIds)
          .limit(maxActivities) as QueryResult;
        if (activitiesResult.error) {
          issues.push({
            domain: 'futureTravel',
            message: 'Future travel activities could not be read: ' + errorMessage(activitiesResult),
            source: 'activities',
          });
        } else {
          records.futureActivities = rowsOf(activitiesResult);
        }
      }
    }
  }
  records.tripDays = records.futureTripDays;
  records.activities = records.futureActivities;

  if (activeTrip) {
    const travelDayResult = await db.from('trip_days')
      .select(TRAVEL_DAY_COLUMNS)
      .eq('trip_id', activeTrip.id)
      .eq('date', activeTrip.local_date)
      .maybeSingle() as QueryResult;
    if (travelDayResult.error) {
      throw new WorkspaceContextError('context_unavailable', 'Could not read the travel day.', {
        domain: 'travel', cause: travelDayResult.error,
      });
    }
    records.activeTravelDay = (travelDayResult.data ?? null) as WorkspaceTripDayRecord | null;
    if (records.activeTravelDay) {
      const stopsResult = await db.from('activities')
        .select(ACTIVITY_COLUMNS)
        .eq('trip_day_id', records.activeTravelDay.id)
        .eq('user_id', userId)
        .order('order_index', { ascending: true })
        .limit(maxActivities) as QueryResult;
      if (stopsResult.error) {
        throw new WorkspaceContextError('context_unavailable', 'Could not read the travel stops.', {
          domain: 'travel', cause: stopsResult.error,
        });
      }
      records.activeTravelStops = rowsOf(stopsResult);
    }
  }
}

async function loadLookaheadRecords(
  input: WorkspaceContextRequest,
  db: DbClient,
  records: WorkspaceContextRecords,
  resolved: Awaited<ReturnType<typeof resolveSettingsAndDate>>,
) {
  const userId = input.userId;
  const { today } = resolved;
  const horizonDays = Math.max(1, Math.min(31, Math.floor(input.horizonDays ?? 21)));
  const horizon = calendarDateOffset(today, horizonDays);
  const maxMeetings = Math.max(1, Math.floor(input.maxMeetings ?? 500));
  const maxEvents = Math.max(1, Math.floor(input.maxEvents ?? 500));
  const maxTrips = Math.max(1, Math.floor(input.maxTrips ?? 50));
  const maxTripDays = Math.max(1, Math.floor(input.maxTripDays ?? 200));
  const maxActivities = Math.max(1, Math.floor(input.maxActivities ?? 500));

  const [meetingsResult, eventsResult, tripsResult] = await Promise.all([
    db.from('meetings')
      .select(MEETING_COLUMNS)
      .eq('user_id', userId)
      .limit(maxMeetings),
    db.from('calendar_events')
      .select(CALENDAR_COLUMNS)
      .eq('user_id', userId)
      .neq('status', 'cancelled')
      .limit(maxEvents),
    db.from('trips')
      .select(TRIP_COLUMNS)
      .eq('user_id', userId)
      .lte('start_date', horizon)
      .gte('end_date', today)
      .limit(maxTrips),
  ]) as QueryResult[];

  if (meetingsResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read meetings for reschedule.', {
      domain: 'meetings', cause: meetingsResult.error,
    });
  }
  if (eventsResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read calendar events for reschedule.', {
      domain: 'calendar', cause: eventsResult.error,
    });
  }
  if (tripsResult.error) {
    throw new WorkspaceContextError('context_unavailable', 'Could not read trips for reschedule.', {
      domain: 'travel', cause: tripsResult.error,
    });
  }
  records.meetings = rowsOf(meetingsResult);
  records.calendarEvents = rowsOf(eventsResult);
  records.trips = rowsOf(tripsResult);
  records.futureTrips = records.trips;

  const tripIds = records.trips.map((trip) => trip.id).filter(Boolean);
  if (tripIds.length > 0) {
    const tripDaysResult = await db.from('trip_days')
      .select('id,trip_id,date')
      .in('trip_id', tripIds)
      .limit(maxTripDays) as QueryResult;
    if (tripDaysResult.error) {
      throw new WorkspaceContextError('context_unavailable', 'Could not read trip days for reschedule.', {
        domain: 'travel', cause: tripDaysResult.error,
      });
    }
    records.tripDays = rowsOf(tripDaysResult);
    records.futureTripDays = records.tripDays;
    const dayIds = records.tripDays.map((day) => day.id).filter(Boolean);
    if (dayIds.length > 0) {
      const activitiesResult = await db.from('activities')
        .select('id,text,trip_day_id,status,fixed_time,time_type,presence,estimate_mins')
        .eq('user_id', userId)
        .in('trip_day_id', dayIds)
        .limit(maxActivities) as QueryResult;
      if (activitiesResult.error) {
        throw new WorkspaceContextError('context_unavailable', 'Could not read travel activities for reschedule.', {
          domain: 'travel', cause: activitiesResult.error,
        });
      }
      records.activities = rowsOf(activitiesResult);
      records.futureActivities = records.activities;
    }
  }
}

export async function loadWorkspaceContext(
  input: WorkspaceContextRequest,
  db: DbClient = supabaseAdmin as unknown as DbClient,
): Promise<WorkspaceContext> {
  if (!input.userId || !input.userId.trim()) {
    throw new WorkspaceContextError('context_unavailable', 'Workspace context requires an authenticated user.', {
      domain: 'settings',
    });
  }
  const scope = input.scope ?? 'day';
  const resolved = await resolveSettingsAndDate({
    ...input,
    // Base context does not use a calendar day, so an invalid saved timezone
    // must not block Capture or Waiting reads.
    strictWorkspaceTimeZone: input.strictWorkspaceTimeZone ?? scope !== 'base',
  }, db);
  const issues: WorkspaceContextIssue[] = [];
  const records = emptyRecords(resolved.settings);

  await loadBaseRecords(input, db, records, issues);
  if (scope === 'day') {
    await loadDayRecords(input, db, records, issues, resolved);
  } else if (scope === 'lookahead') {
    await loadLookaheadRecords(input, db, records, resolved);
  }

  const capturedAt = new Date().toISOString();
  return {
    schemaVersion: 1,
    provider: 'server.workspace_context',
    userId: input.userId,
    scope,
    day: resolved.day,
    today: resolved.today,
    timeZone: resolved.timeZone,
    timeZoneSource: resolved.timeZoneSource,
    nowIso: resolved.now.toISOString(),
    capturedAt,
    status: issues.length > 0 ? 'partial' : 'available',
    freshness: {
      capturedAt,
      asOf: resolved.day,
    },
    localNow: {
      year: resolved.nowParts.year,
      month: resolved.nowParts.month,
      day: resolved.nowParts.day,
      hour: resolved.nowParts.hour,
      minute: resolved.nowParts.minute,
    },
    domains: domainMap(scope, issues),
    issues,
    records,
  };
}

/**
 * Fail loudly when a caller needs context that is missing, partial or
 * unavailable. With no domain list, any recorded issue is a failure.
 */
export function assertCompleteWorkspaceContext(
  context: WorkspaceContext,
  requiredDomains?: readonly WorkspaceContextDomain[],
): void {
  if (!requiredDomains || requiredDomains.length === 0) {
    if (context.status !== 'available') {
      throw new WorkspaceContextError(
        'context_unavailable',
        'Workspace context is partial: ' + context.issues.map((issue) => issue.message).join(' '),
        { domain: context.issues[0]?.domain ?? null },
      );
    }
    return;
  }
  const problems: string[] = [];
  for (const domain of requiredDomains) {
    const state = context.domains[domain];
    if (!state || state.availability !== 'available') {
      problems.push(`${domain}: ${state?.note ?? 'not loaded'}`);
    }
    const issue = context.issues.find((item) => item.domain === domain);
    if (issue) problems.push(`${domain}: ${issue.message}`);
  }
  if (problems.length > 0) {
    throw new WorkspaceContextError(
      'context_unavailable',
      'Workspace context is not complete: ' + problems.join('; '),
      { domain: requiredDomains[0] },
    );
  }
}

export type WorkspaceSnapshotOptions = {
  surface: string;
  travelDetails?: boolean;
  travelProjection?: { blockedMins?: number | null; taskCapacity?: number | null } | null;
  maxItems?: number;
  capturedAt?: string;
  evidence?: UniversalContextEvidence[];
};

function clockMinutes(value: string | null | undefined): number | null {
  if (!value || !/^\d{1,2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
}

/**
 * Build the canonical Universal Context Snapshot from provider records. The
 * day route supplies its computed travel projection; no engine rebuilds the
 * snapshot from its own queries.
 */
export function buildWorkspaceContextSnapshot(
  context: WorkspaceContext,
  options: WorkspaceSnapshotOptions,
): UniversalContextSnapshot {
  const day = context.day;
  const timeZone = context.timeZone;
  const capturedAt = options.capturedAt ?? context.capturedAt;
  const travelDetails = options.travelDetails !== false;
  const tasks = context.records.tasks;
  const jobs = context.records.jobs;
  const meetings = context.records.meetings.filter((meeting) =>
    meeting.source !== 'outlook' && !['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled'),
  );
  const events = context.records.calendarEvents.filter((event) => event.status !== 'cancelled');
  const provenance = (source: string, note?: string) => ({
    source,
    capturedAt,
    asOf: day,
    completeness: 'complete' as const,
    note: note ?? null,
  });
  const trip = context.records.activeTrip;
  const travelDay = context.records.activeTravelDay;
  const travelStops = context.records.activeTravelStops;
  const travelProjection = options.travelProjection;

  return buildUniversalContextSnapshot({
    userId: null,
    surface: options.surface,
    capturedAt,
    timeZone,
    maxItems: options.maxItems ?? 300,
    slices: {
      tasks: {
        items: tasks.map((task) => ({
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
        knownCount: tasks.length,
        availability: 'available',
        provenance: provenance(`${options.surface}.tasks`, 'Open task ledger; completed-task history is not included in this slice.'),
      },
      jobs: {
        items: jobs.map((job) => ({
          id: job.id,
          name: job.name,
          locationText: job.location_text ?? null,
          scheduledDate: job.scheduled_date ?? null,
        })),
        knownCount: jobs.length,
        availability: 'available',
        provenance: provenance(`${options.surface}.jobs`, 'Workspace Job records; task counts and linked records are separate slices.'),
      },
      meetings: {
        items: meetings.map((meeting) => ({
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
        provenance: provenance(`${options.surface}.meetings`, 'Meetings for the requested workspace-local day, including untimed commitments.'),
      },
      calendar: {
        items: events.map((event) => ({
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
        provenance: provenance(`${options.surface}.calendar_events`, 'Calendar events overlapping the requested workspace-local day.'),
      },
      travel: {
        items: travelDetails && trip && travelDay ? [{
          tripId: trip.id,
          tripName: trip.name,
          intent: trip.intent === 'work' || trip.intent === 'personal' ? trip.intent : null,
          dayId: travelDay.id,
          dayDate: travelDay.date,
          timeZone: trip.time_zone || 'UTC',
          dayStartMins: clockMinutes(travelDay.day_start),
          dayEndMins: clockMinutes(travelDay.day_end),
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
        knownCount: travelDetails ? (trip && travelDay ? 1 : 0) : null,
        availability: travelDetails ? 'available' : 'partial',
        provenance: {
          ...provenance(
            `${options.surface}.travel`,
            'The active Trip-local day; Trip timezone is carried separately from workspace timezone.',
          ),
          completeness: travelDetails ? 'complete' as const : 'partial' as const,
          note: travelDetails ? null : 'Travel details are withheld by the credential scope; only derived capacity impact is available.',
        },
      },
    },
    evidence: options.evidence ?? [],
  });
}

/** Capture's authorised task/job/place graph, projected from provider records. */
export function captureGraphFromWorkspaceContext(context: WorkspaceContext): CaptureGraphContext {
  const jobs = context.records.jobs;
  return {
    tasks: context.records.tasks.map((task) => ({
      id: task.id,
      text: task.text,
      status: task.status,
      jobId: task.job_id,
      surfaceDate: task.surface_date,
      dueDate: task.due_date,
    })),
    jobs: jobs.map((job) => ({
      id: job.id,
      name: job.name,
      aliases: job.location_text ? [job.location_text] : [],
      client: job.client ?? null,
      codes: jobCodesFromName(job.name),
    })),
    places: [
      ...context.records.savedPlaces.map((place) => ({
        id: place.id,
        name: place.name,
        keywords: place.keywords ?? [],
      })),
      ...jobs
        .filter((job) => !!job.location_text)
        .map((job) => ({ id: job.id, name: job.location_text as string })),
    ],
    meetings: [...context.records.meetings, ...context.records.futureMeetings].map((meeting) => ({
      id: meeting.id,
      text: meeting.text,
      startAt: meeting.start_time ?? null,
      durationMins: Number(meeting.duration_mins || 0),
      jobId: meeting.job_id ?? null,
      locationText: meeting.location_text ?? null,
      status: meeting.status ?? null,
    })),
    activities: [...context.records.activities, ...context.records.futureActivities].map((activity) => ({
      id: activity.id,
      text: activity.text,
      locationText: activity.location_text ?? null,
      jobId: activity.job_id ?? null,
      tripDayId: activity.trip_day_id ?? null,
      status: activity.status ?? null,
    })),
    people: jobs
      .filter((job) => typeof job.client === 'string' && job.client.trim())
      .map((job) => ({
        id: `client:${String(job.client).trim().toLocaleLowerCase()}`,
        name: String(job.client).trim(),
        aliases: [job.name].filter(Boolean) as string[],
      })),
    timeZone: context.timeZone,
  };
}
