'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { localDateStr } from '@/lib/timeFormat';
import type { Task, Meeting } from '@/lib/taskTypes';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import type { TravelPresenceStop } from '@/lib/travelPresence';
import { buildLiveDayPlan } from '@/lib/thinking/v3/liveDay';
import { buildDayCommitments, computeAvailability } from '@/lib/calendar/planning';
import { deriveDayTravelProjection } from '@/lib/today/dayTravelProjection';
import { deriveTravelDayCommitments } from '@/lib/today/travelDayCommitments';

type DayItem = {
  id: string;
  title: string;
  kind: string;
  time?: string | null;
  href?: string;
  detail?: string | null;
  done?: boolean;
};

function localDayStart(date: string, clock = '00:00') {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = clock.split(':').map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

function clockLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function validClock(value: unknown): value is string {\n  return typeof value === 'string' && /^([01]\\d|2[0-3]):[0-5]\\d$/.test(value);\n}\n\nfunction timeOfDay(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^([01]\\d|2[0-3]):[0-5]\\d$/.test(value)) return value;
  return clockLabel(value);
}

export default function SelectedDayView({ date, userId }: { date: string; userId: string }) {
  const [items, setItems] = useState<DayItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      const start = localDayStart(date);
      const end = localDayStart(date);
      end.setDate(end.getDate() + 1);
      const startIso = start.toISOString();
      const endIso = end.toISOString();

      const [tasksResult, meetingsResult, eventsResult, jobsResult, tripsResult, tripDaysResult, settingsResult, historyResult] = await Promise.all([
        supabase.from('tasks').select('*').eq('user_id', userId).or(`surface_date.eq.${date},due_date.eq.${date}`).order('order_index', { ascending: true }),
        supabase.from('meetings').select('id,text,start_time,duration_mins,source,job_id').eq('user_id', userId).or(`start_time.is.null,and(start_time.gte.${startIso},start_time.lt.${endIso})`),
        supabase.from('calendar_events').select('id,title,start_at,end_at,all_day,location,status').eq('user_id', userId).neq('status', 'cancelled').lt('start_at', endIso).gt('end_at', startIso),
        supabase.from('jobs').select('id,name,client,scheduled_date').eq('user_id', userId),
        supabase.from('trips').select('id,name,start_date,end_date,intent').eq('user_id', userId).lte('start_date', date).gte('end_date', date),
        supabase.from('trip_days').select('id,trip_id,date').eq('date', date),
        supabase.from('user_settings').select('work_start,work_end,work_days').eq('user_id', userId).maybeSingle(),
        supabase.from('tasks').select('text,actual_mins,location_text,lat,lng,job_id,created_at,completed_at,estimate_mins,logged_mins,due_today,surface_date,source,intended_time').eq('user_id', userId).eq('status', 'done').not('actual_mins', 'is', null).order('completed_at', { ascending: false }).limit(250),
      ]);

      if (cancelled) return;
      const failed = [tasksResult, meetingsResult, eventsResult, jobsResult, tripsResult, tripDaysResult, settingsResult, historyResult].find((result) => result.error);
      if (failed?.error) {
        setError("Couldn't load the full day. Try again.");
        setLoading(false);
        return;
      }

      const trips = (tripsResult.data || []) as Array<{ id: string; name: string | null; intent: string | null; start_date: string; end_date: string }>;
      const tripDays = (tripDaysResult.data || []) as Array<{ id: string; trip_id: string; date: string }>;
      const activitiesResult = tripDays.length
        ? await supabase.from('activities').select('id,text,activity_type,fixed_time,time_type,location_text,trip_day_id,status,stop_kind,presence,estimate_mins,job_id').eq('user_id', userId).in('trip_day_id', tripDays.map((day) => day.id))
        : { data: [], error: null };
      if (cancelled) return;
      if (activitiesResult.error) {
        setError('Travel items could not load.');
        setLoading(false);
        return;
      }

      const selectedTasks = ((tasksResult.data || []) as Task[]).filter((task) =>
        task.surface_date?.slice(0, 10) === date ||
        (task.due_date?.slice(0, 10) === date && (!task.surface_date || task.surface_date.slice(0, 10) <= date))
      );
      const datedJobIds = new Set(selectedTasks.map((task) => task.job_id).filter(Boolean));
      const meetings = (meetingsResult.data || []) as Meeting[];
      const calendarEvents = (eventsResult.data || []) as Array<{ start_at: string; end_at: string; title: string; id: string; all_day: boolean; location: string | null }>;
      const baseCommitments = buildDayCommitments({ calendarEvents, meetings });
      const settings = settingsResult.data;
      const workStart = validClock(settings?.work_start) ? settings.work_start : '08:00';
      const workEnd = validClock(settings?.work_end) ? settings.work_end : '16:00';
      const workDays = Array.isArray(settings?.work_days) && settings.work_days.length
        ? settings.work_days as number[]
        : [1, 2, 3, 4, 5];
      const planStart = localDayStart(date, workStart);
      const workStartMins = Number(workStart.slice(0, 2)) * 60 + Number(workStart.slice(3, 5));
      const workEndMins = Number(workEnd.slice(0, 2)) * 60 + Number(workEnd.slice(3, 5));
      const isWorkDay = workDays.includes(planStart.getDay());
      const availability = computeAvailability({
        now: planStart,
        workStartMins,
        workEndMins,
        isWorkDay,
        commitments: baseCommitments,
      });

      const activities = (activitiesResult.data || []) as Array<TravelPresenceStop & {
        fixed_time?: string | null;
        time_type?: string | null;
        location_text?: string | null;
        activity_type?: string | null;
        trip_day_id: string;
      }>;
      const travelDisplay: ReturnType<typeof deriveTravelDayCommitments>['display'] = [];
      const travelPlanning: ReturnType<typeof deriveTravelDayCommitments>['planning'] = [];
      for (const tripDay of tripDays) {
        const trip = trips.find((item) => item.id === tripDay.trip_id);
        if (!trip) continue;
        const projection = deriveTravelDayCommitments(
          activities.filter((activity) => activity.trip_day_id === tripDay.id),
          date,
          trip.id
        );
        travelDisplay.push(...projection.display);
        travelPlanning.push(...projection.planning);
      }

      const travelProjection = deriveDayTravelProjection({
        stops: activities,
        minutesLeftInWorkWindow: isWorkDay ? Math.max(0, workEndMins - workStartMins) : 0,
        fullWorkWindowMins: Math.max(0, workEndMins - workStartMins),
        availableTaskMins: availability.availableMinutes,
      });

      const fixedTaskCommitments = selectedTasks
        .filter((task) => task.status !== 'done' && validClock(task.intended_time) && task.estimate_mins > 0)
        .map((task) => {
          const [hour, minute] = task.intended_time!.split(':').map(Number);
          const taskStart = new Date(planStart.getFullYear(), planStart.getMonth(), planStart.getDate(), hour, minute);
          return { start: taskStart, end: new Date(taskStart.getTime() + task.estimate_mins * 60000) };
        });
      const planningCommitments = [...baseCommitments, ...travelPlanning, ...fixedTaskCommitments];
      const history = (historyResult.data || []) as HistoricalTask[];
      const future = date > localDateStr(new Date());
      const openTasks = future
        ? selectedTasks.filter((task) => task.status !== 'done' && !validClock(task.intended_time))
        : [];
      const livePlan = future && openTasks.length
        ? buildLiveDayPlan({
            now: planStart,
            openTasks,
            orderedIds: openTasks.slice().sort((a, b) => a.order_index - b.order_index).map((task) => task.id),
            history,
            remainingWindowMins: travelProjection.taskCapacity,
            commitments: planningCommitments,
            workEndMins,
          })
        : null;

      const taskItems: DayItem[] = selectedTasks.map((task) => {
        const planned = livePlan?.byId[task.id];
        const projectedTime = planned?.inWindow && planned.projectedStartMs != null
          ? new Date(planned.projectedStartMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : null;
        const completedTime = task.status === 'done' ? clockLabel(task.completed_at) : null;
        const time = future
          ? timeOfDay(task.intended_time) || projectedTime
          : completedTime || timeOfDay(task.intended_time);
        const placementDetail = future && !task.intended_time && planned
          ? planned.inWindow
            ? planned.durationKnown ? planned.fitLabel : `Approx. · ${planned.fitLabel}`
            : `Not placed · ${planned.reason}`
          : task.status === 'done' ? 'Done' : null;
        return {
          id: `task-${task.id}`,
          title: task.text,
          kind: 'Task',
          time,
          href: task.job_id ? `/jobs/${task.job_id}` : undefined,
          detail: placementDetail,
          done: task.status === 'done',
        };
      });

      const rows: DayItem[] = [
        ...taskItems,
        ...meetings.map((meeting) => ({
          id: `meeting-${meeting.id}`,
          title: meeting.text || 'Meeting',
          kind: 'Meeting',
          time: clockLabel(meeting.start_time),
          href: `/meetings/${meeting.id}`,
        })),
        ...calendarEvents.map((event) => ({
          id: `event-${event.id}`,
          title: event.title || 'Calendar event',
          kind: 'Calendar',
          time: event.all_day ? 'All day' : clockLabel(event.start_at),
          detail: event.location,
        })),
        ...((jobsResult.data || []) as Array<{ id: string; name: string; client: string | null; scheduled_date: string | null }>)
          .filter((job) => job.scheduled_date === date || datedJobIds.has(job.id))
          .map((job) => ({ id: `job-${job.id}`, title: job.name, kind: 'Job', detail: job.client, href: `/jobs/${job.id}` })),
        ...trips.map((trip) => ({ id: `trip-${trip.id}`, title: trip.name || 'Trip', kind: 'Travel', detail: `${trip.start_date} – ${trip.end_date}`, href: `/travel/${trip.id}` })),
        ...travelDisplay.map((item) => ({
          id: item.id,
          title: item.title,
          kind: 'Travel stop',
          time: item.start_at === item.end_at ? null : clockLabel(item.start_at),
          detail: activities.find((activity) => `travel-${activity.id}` === item.id)?.location_text || 'Trip stop',
          href: item.href,
        })),
      ];

      const unique = new Map(rows.map((item) => [item.id, item] as const));
      setItems([...unique.values()].sort((a, b) => {
        const aTime = a.time && a.time !== 'All day' ? a.time : '99:99';
        const bTime = b.time && b.time !== 'All day' ? b.time : '99:99';
        return aTime.localeCompare(bTime);
      }));
      setLoading(false);
    }
    void load();
    return () => { cancelled = true; };
  }, [date, userId]);

  const today = localDateStr(new Date());
  const relation = date < today ? 'past' : date > today ? 'future' : 'today';
  const label = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <section className="selected-day-view" data-day-relation={relation} data-day-projection={relation === 'future' ? 'provisional' : 'recorded'} aria-label={`Everything scheduled for ${label}`}>
      <header className="selected-day-view-heading">
        <div>
          <p className="job-detail-kicker">{relation === 'today' ? 'Today' : relation === 'past' ? 'Past day' : 'Upcoming day'}</p>
          <h2>{label}</h2>
        </div>
        <span>{loading ? 'Loading…' : `${items.length} item${items.length === 1 ? '' : 's'}`}</span>
      </header>
      {error ? <p role="alert" className="empty-state-sub">{error}</p> : null}
      {!loading && !error && items.length === 0 ? (
        <div className="selected-day-empty">
          <strong>{relation === 'past' ? 'Nothing recorded for this day.' : relation === 'future' ? 'Nothing assigned to this day yet.' : 'Nothing dated for today.'}</strong>
          <p>{relation === 'past' ? 'This is the record of what was assigned to the day.' : relation === 'future' ? 'Items assigned to this date will appear here.' : 'Only items explicitly assigned to this date appear here.'}</p>
        </div>
      ) : null}
      <div className="selected-day-view-list">
        {items.map((item) => {
          const content = (
            <>
              <span className="selected-day-kind">{item.kind}</span>
              <span className={item.done ? 'selected-day-title is-done' : 'selected-day-title'}>{item.title}</span>
              <span className="selected-day-detail">{[item.time, item.detail].filter(Boolean).join(' · ')}</span>
            </>
          );
          return item.href
            ? <Link key={item.id} href={item.href} className="selected-day-item">{content}<span aria-hidden="true">›</span></Link>
            : <div key={item.id} className="selected-day-item">{content}</div>;
        })}
      </div>
    </section>
  );
}
