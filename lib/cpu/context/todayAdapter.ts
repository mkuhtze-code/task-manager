import type { Job } from '@/lib/jobTypes';
import type { Meeting, Task } from '@/lib/taskTypes';
import type { TravelPresenceStop } from '@/lib/travelPresence';
import {
  buildUniversalContextSnapshot,
  type ContextCompleteness,
  type ContextProvenance,
  type UniversalContextSnapshot,
} from './contract';

type CalendarContextRecord = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day?: boolean;
  location?: string | null;
  status?: string | null;
};

type TodayTravelContext = {
  tripId: string;
  tripName: string;
  intent?: 'work' | 'personal' | null;
  timeZone?: string | null;
  dayId?: string | null;
  dayDate?: string | null;
  dayStart?: string | null;
  dayEnd?: string | null;
  remainingMins?: number | null;
  plannedMins?: number | null;
  baseDriveMins?: number | null;
  baseLocationText?: string | null;
  stops: Array<TravelPresenceStop & {
    fixed_time?: string | null;
    time_type?: string | null;
    location_text?: string | null;
    activity_type?: string | null;
    drive_mins_to_next?: number | null;
    order_index?: number | null;
  }>;
};

function clockMinutes(value: string | null | undefined): number | null {
  if (!value || !/^\d{1,2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/**
 * Promote the exact data already loaded by Today into the common intelligence
 * contract. This is a read-only projection: it neither fetches nor writes.
 */
export function buildTodaySurfaceContextSnapshot(input: {
  userId: string | null;
  date: string;
  timeZone: string | null;
  ready: boolean;
  capturedAt?: string;
  tasks: readonly Task[];
  jobs: readonly Job[];
  meetings: readonly Meeting[];
  calendarEvents: readonly CalendarContextRecord[];
  travel: TodayTravelContext | null;
}): UniversalContextSnapshot {
  const capturedAt = input.capturedAt ?? new Date().toISOString();
  const completeness: ContextCompleteness = input.ready ? 'complete' : 'partial';
  const provenance = (source: string): ContextProvenance => ({
    source,
    capturedAt,
    asOf: input.date,
    completeness,
    note: input.ready ? null : 'Today is still loading; this slice may be incomplete.',
  });
  const availability = input.ready ? 'available' as const : 'partial' as const;

  return buildUniversalContextSnapshot({
    userId: input.userId,
    surface: 'today',
    capturedAt,
    timeZone: input.timeZone,
    maxItems: 300,
    slices: {
      tasks: {
        items: input.tasks.map((task) => ({
          id: task.id,
          text: task.text,
          status: task.status === 'done' ? 'done' as const : task.status === 'active' ? 'active' as const : 'open' as const,
          estimateMins: task.estimate_mins ?? null,
          remainingMins: Math.max(0, Number(task.estimate_mins || 0) - Number(task.logged_mins || 0)),
          surfaceDate: task.surface_date ?? null,
          dueDate: task.due_date ?? null,
          intendedTime: task.intended_time ?? null,
          timeRole: task.time_role ?? null,
          placementState: task.intended_time ? 'timed' : 'flexible',
          isCarriedForward: Boolean(task.surface_date && task.surface_date.slice(0, 10) < input.date),
          durationKnown: Number(task.estimate_mins || 0) > 0,
          jobId: task.job_id ?? null,
          locationText: task.location_text ?? null,
        })),
        knownCount: input.ready ? input.tasks.length : null,
        availability,
        provenance: provenance('today.tasks'),
      },
      jobs: {
        items: input.jobs.map((job) => ({
          id: job.id,
          name: job.name,
          locationText: job.location_text ?? null,
          scheduledDate: (job as Job & { scheduled_date?: string | null }).scheduled_date ?? null,
        })),
        knownCount: input.ready ? input.jobs.length : null,
        availability,
        provenance: provenance('today.jobs'),
      },
      meetings: {
        items: input.meetings.map((meeting) => ({
          id: meeting.id,
          text: meeting.text,
          startAt: meeting.start_time ?? null,
          durationMins: meeting.duration_mins ?? null,
          status: meeting.status ?? null,
          jobId: meeting.job_id ?? null,
          locationText: meeting.location_text ?? null,
        })),
        knownCount: input.ready ? input.meetings.length : null,
        availability,
        provenance: provenance('today.meetings'),
      },
      calendar: {
        items: input.calendarEvents.map((event) => ({
          id: event.id,
          title: event.title,
          startAt: event.start_at,
          endAt: event.end_at,
          allDay: event.all_day ?? false,
          locationText: event.location ?? null,
          status: event.status ?? null,
        })),
        knownCount: input.ready ? input.calendarEvents.length : null,
        availability,
        provenance: provenance('today.calendar_events'),
      },
      travel: input.travel ? {
        items: [{
          tripId: input.travel.tripId,
          tripName: input.travel.tripName,
          intent: input.travel.intent ?? null,
          dayId: input.travel.dayId ?? null,
          dayDate: input.travel.dayDate ?? input.date,
          timeZone: input.travel.timeZone ?? input.timeZone,
          dayStartMins: clockMinutes(input.travel.dayStart),
          dayEndMins: clockMinutes(input.travel.dayEnd),
          plannedMins: input.travel.plannedMins ?? null,
          remainingMins: input.travel.remainingMins ?? null,
          baseDriveMins: input.travel.baseDriveMins ?? null,
          baseLocationText: input.travel.baseLocationText ?? null,
          stops: input.travel.stops.map((stop, index) => ({
            id: stop.id,
            label: stop.text ?? 'Travel stop',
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
        }],
        knownCount: 1,
        availability,
        provenance: provenance('today.travel'),
      } : {
        items: [],
        knownCount: input.ready ? 0 : null,
        availability,
        provenance: provenance('today.travel'),
      },
    },
  });
}
