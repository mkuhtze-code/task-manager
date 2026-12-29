/**
 * Data loaders for the four primary screens.
 *
 * The screen pages and the idle prefetcher share these loaders, so both read
 * the same rows with the same filters and write the same cache shape.
 */

import { supabase } from '@/lib/supabaseClient';
import type { Job } from '@/lib/jobTypes';
import type { Meeting } from '@/lib/meetingTypes';
import type { Task } from '@/lib/taskTypes';
import { buildJobPortfolioReadModel } from '@/lib/jobs/portfolioReadModel';
import type { JobEvidenceSummary } from '@/components/DesktopJobCard';
import { TASK_COLUMNS } from '@/lib/today/constants';
import { cacheOpenTasks, loadCachedOpenTasks } from '@/lib/offline/taskBridge';
import { writeScreenCache } from './screenCache';

export type EvidenceCounts = Record<string, JobEvidenceSummary>;

export type JobsScreenData = {
  jobs: Job[];
  tasksByJob: Record<string, Task[]>;
  evidenceByJob: EvidenceCounts;
  driveByJob: Record<string, string>;
};

export type MeetingCalendarEvent = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
  status: string | null;
};

export type MeetingsScreenData = {
  meetings: Meeting[];
  calendarEvents: MeetingCalendarEvent[];
  jobs: Job[];
  openActionsByMeeting: Record<string, number>;
};

export type TravelTrip = Record<string, unknown> & {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  created_at: string;
};

export type TravelScreenData = {
  trips: TravelTrip[];
  stopCountByTrip: Record<string, number>;
};

export type ScreenLoadResult<T> =
  | { data: T; error: null }
  | { data: null; error: string };

const inflight = new Map<string, Promise<ScreenLoadResult<unknown>>>();

function sharedLoad<T>(key: string, run: () => Promise<ScreenLoadResult<T>>): Promise<ScreenLoadResult<T>> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<ScreenLoadResult<T>>;
  const promise = run().finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  inflight.set(key, promise as Promise<ScreenLoadResult<unknown>>);
  return promise;
}

async function readJobsScreen(userId: string): Promise<ScreenLoadResult<JobsScreenData>> {
  const [
    jobsResult,
    tasksResult,
    jobMediaResult,
    meetingsResult,
    observationsResult,
    activitiesResult,
    jobDriveLinksResult,
  ] = await Promise.all([
    supabase
      .from('jobs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),

    supabase
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .not('job_id', 'is', null)
      .order('order_index', { ascending: true }),

    supabase
      .from('job_media')
      .select('id, job_id, media_type')
      .eq('user_id', userId),

    supabase
      .from('meetings')
      .select('id, job_id')
      .eq('user_id', userId)
      .not('job_id', 'is', null),

    /*
     * Observations are joined to Jobs through meetings.
     * We fetch the meeting relationship first, then count observations
     * after the meeting list is known.
     */
    supabase
      .from('meeting_observations')
      .select('id, meeting_id')
      .eq('user_id', userId),

    supabase
      .from('activities')
      .select('id, job_id, trip_day_id')
      .eq('user_id', userId)
      .not('job_id', 'is', null),

    supabase
      .from('job_drive_links')
      .select('job_id, folder_name')
      .eq('user_id', userId),
  ]);

  if (jobsResult.error) {
    console.error(jobsResult.error);
    return { data: null, error: "Jobs couldn't load — tap to retry" };
  }
  if (tasksResult.error) {
    console.error(tasksResult.error);
    return { data: null, error: "Jobs couldn't load — tap to retry" };
  }
  if (jobMediaResult.error) {
    console.error(jobMediaResult.error);
    return { data: null, error: "Job evidence couldn't load — tap to retry" };
  }
  if (meetingsResult.error) {
    console.error(meetingsResult.error);
    return { data: null, error: "Job activity couldn't load — tap to retry" };
  }
  if (observationsResult.error) {
    console.error(observationsResult.error);
    return { data: null, error: "Job observations couldn't load — tap to retry" };
  }
  if (activitiesResult.error) {
    console.error(activitiesResult.error);
    return { data: null, error: "Job site days couldn't load — tap to retry" };
  }
  // Drive links are supplementary: a Drive read must not block the register.
  if (jobDriveLinksResult.error) {
    console.error(jobDriveLinksResult.error);
  }

  const jobsList = (jobsResult.data || []) as Job[];
  const tasks = (tasksResult.data || []) as Task[];
  const { tasksByJob, evidenceByJob } = buildJobPortfolioReadModel({
    tasks,
    jobMedia: jobMediaResult.data || [],
    meetings: meetingsResult.data || [],
    observations: observationsResult.data || [],
    activities: activitiesResult.data || [],
  });

  // First link wins: a Job linked through two accounts keeps a stable chip.
  const driveByJob: Record<string, string> = {};
  for (const link of (jobDriveLinksResult.data || []) as { job_id: string; folder_name: string }[]) {
    if (!driveByJob[link.job_id]) driveByJob[link.job_id] = link.folder_name;
  }

  const data: JobsScreenData = { jobs: jobsList, tasksByJob, evidenceByJob, driveByJob };
  writeScreenCache(userId, 'jobs', data);
  return { data, error: null };
}

export function loadJobsScreen(userId: string): Promise<ScreenLoadResult<JobsScreenData>> {
  return sharedLoad(`jobs:${userId}`, () => readJobsScreen(userId));
}

async function readMeetingsScreen(userId: string): Promise<ScreenLoadResult<MeetingsScreenData>> {
  // These four reads do not depend on each other. Start them together so
  // Meetings waits for one round trip, not four.
  const meetingsPromise = supabase
    .from('meetings')
    .select('*')
    .eq('user_id', userId)
    .neq('source', 'outlook')
    .order('created_at', { ascending: false });

  const jobsPromise = supabase
    .from('jobs')
    .select('*')
    .eq('user_id', userId);

  // Provider-owned calendar events stay read-only and retain their provider
  // identity. Legacy Outlook meeting mirrors are excluded above to prevent
  // showing the same commitment twice.
  const calendarStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const calendarEnd = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
  const eventsPromise = supabase
    .from('calendar_events')
    .select('id,title,start_at,end_at,all_day,location,status')
    .eq('user_id', userId)
    .neq('status', 'cancelled')
    .lt('start_at', calendarEnd)
    .gt('end_at', calendarStart)
    .order('start_at', { ascending: true });

  const actionsPromise = Promise.resolve(
    supabase
      .from('meeting_actions')
      .select('meeting_id, task_id')
      .eq('user_id', userId)
      .is('task_id', null)
  )
    .then(({ data }) => data)
    .catch((e: unknown) => {
      console.warn('[Meetings] open actions unavailable', e);
      return null;
    });

  const [meetingResult, jobResult, eventResult, actionRows] = await Promise.all([
    meetingsPromise,
    jobsPromise,
    eventsPromise,
    actionsPromise,
  ]);

  const { data: meetingRows, error: meetingErr } = meetingResult;
  if (meetingErr) {
    console.error(meetingErr);
    return { data: null, error: "Meetings couldn't load — tap to retry" };
  }

  const { data: jobRows } = jobResult;
  const { data: eventRows, error: eventError } = eventResult;
  let calendarEvents: MeetingCalendarEvent[] = [];
  if (eventError) {
    console.warn('[Meetings] external calendar events unavailable', eventError);
  } else {
    calendarEvents = (eventRows ?? []) as MeetingCalendarEvent[];
  }

  const openActionsByMeeting: Record<string, number> = {};
  if (actionRows) {
    for (const row of actionRows as { meeting_id: string; task_id: string | null }[]) {
      if (!row.meeting_id) continue;
      openActionsByMeeting[row.meeting_id] = (openActionsByMeeting[row.meeting_id] ?? 0) + 1;
    }
  }

  const data: MeetingsScreenData = {
    meetings: (meetingRows as Meeting[]) || [],
    calendarEvents,
    jobs: (jobRows as Job[]) || [],
    openActionsByMeeting,
  };
  writeScreenCache(userId, 'meetings', data);
  return { data, error: null };
}

export function loadMeetingsScreen(userId: string): Promise<ScreenLoadResult<MeetingsScreenData>> {
  return sharedLoad(`meetings:${userId}`, () => readMeetingsScreen(userId));
}

async function readTravelScreen(): Promise<ScreenLoadResult<TravelScreenData>> {
  const { data, error: tripsError } = await supabase
    .from('trips')
    .select('*')
    .order('start_date', { ascending: true });

  if (tripsError) {
    console.error(tripsError);
    return { data: null, error: "Trips couldn't load — tap to retry" };
  }

  const list = (data as TravelTrip[]) || [];
  const counts: Record<string, number> = {};
  if (list.length > 0) {
    try {
      const ids = list.map((trip) => trip.id);
      const { data: dayRows } = await supabase
        .from('trip_days')
        .select('id, trip_id')
        .in('trip_id', ids);
      if (dayRows && dayRows.length > 0) {
        const dayIds = dayRows.map((day: { id: string }) => day.id);
        const tripByDay = new Map(
          dayRows.map((day: { id: string; trip_id: string }) => [day.id, day.trip_id])
        );
        const { data: acts } = await supabase
          .from('activities')
          .select('trip_day_id')
          .in('trip_day_id', dayIds);
        if (acts) {
          for (const activity of acts as { trip_day_id: string }[]) {
            const tripId = tripByDay.get(activity.trip_day_id);
            if (tripId) counts[tripId] = (counts[tripId] ?? 0) + 1;
          }
        }
      }
      // Linked events show as stops in the trip and count on Travel.
      const [{ data: linkedMeetings }, { data: linkedEvents }] = await Promise.all([
        supabase.from('meetings').select('trip_id').not('trip_id', 'is', null).in('status', ['scheduled', 'tentative']),
        supabase.from('calendar_events').select('trip_id').not('trip_id', 'is', null).in('status', ['confirmed', 'tentative']),
      ]);
      const tripIds = new Set(list.map((trip) => trip.id));
      for (const row of [...(linkedMeetings ?? []), ...(linkedEvents ?? [])] as Array<{ trip_id?: string | null }>) {
        if (row.trip_id && tripIds.has(row.trip_id)) {
          counts[row.trip_id] = (counts[row.trip_id] ?? 0) + 1;
        }
      }
    } catch (e) {
      console.warn('[Travel] stop counts unavailable', e);
    }
  }

  return { data: { trips: list, stopCountByTrip: counts }, error: null };
}

export function loadTravelScreen(userId: string): Promise<ScreenLoadResult<TravelScreenData>> {
  return sharedLoad(`travel:${userId}`, async () => {
    const result = await readTravelScreen();
    if (result.data) writeScreenCache(userId, 'travel', result.data);
    return result;
  });
}

/**
 * Warm Today's local task list for the next visit. Today already paints tasks
 * from the offline task cache, so this only refreshes that same cache.
 */
export async function prefetchTodayTasks(userId: string): Promise<boolean> {
  return sharedLoad(`today:${userId}`, async () => {
    const { data, error } = await supabase
      .from('tasks')
      .select(TASK_COLUMNS)
      .neq('status', 'done')
      .order('order_index', { ascending: true });
    if (error || !data) return { data: null as never, error: 'Today tasks unavailable' };
    cacheOpenTasks(userId, data as Task[]);
    return { data: data as never, error: null as never };
  }).then((result) => result.error === null);
}

export function hasTodayCache(userId: string): boolean {
  return Boolean(loadCachedOpenTasks(userId).updatedAt);
}
