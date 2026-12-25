'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { localDateStr } from '@/lib/timeFormat';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { SkeletonSwap } from '@/lib/ui/motion';
import type { Task, Meeting } from '@/lib/taskTypes';
import { getTaskReadiness } from '@/lib/taskReadiness';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import { durationSourceFrom, trainableActualMins } from '@/lib/thinking/durationQuality';
import type { TravelPresenceStop } from '@/lib/travelPresence';
import { buildMultiDayAllocation, type MultiDayAllocationDayInput } from '@/lib/thinking/v3/multiDay';
import { buildDayCommitments, computeAvailability } from '@/lib/calendar/planning';
import {
  DAY_SEGMENTS,
  commitmentMinute,
  deriveDayObjectSegments,
  isDayAnchorWorkRow,
  taskMinute,
  type DayObjectCommitment,
  type DayObjectRow,
} from '@/lib/today/dayObject';
import { deriveDayTravelProjection } from '@/lib/today/dayTravelProjection';
import { deriveTravelDayCommitments } from '@/lib/today/travelDayCommitments';
import { projectCommitments } from '@/lib/commitments/project';

type DayItem = {
  id: string;
  title: string;
  kind: string;
  time?: string | null;
  href?: string;
  detail?: string | null;
  done?: boolean;
  approximate?: boolean;
};

type DayGroup = { id: string; label: string; items: DayItem[] };
type SelectedTaskRow = DayObjectRow & { task: Task };

function addCalendarDays(date: string, amount: number): string {
  const next = localDayStart(date, '12:00');
  next.setDate(next.getDate() + amount);
  return localDateStr(next);
}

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

function tripDateRange(start: string, end: string): string {
  const fmt = (value: string) => {
    if (!value) return '';
    const date = new Date(value.length <= 10 ? value + 'T12:00:00' : value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };
  const range = [fmt(start), fmt(end)].filter(Boolean).join(' – ');
  return range || 'Dates not set';
}

function timeOfDay(value: string | null | undefined): string | null {
  if (!value) return null;
  return taskMinute(value) == null ? clockLabel(value) : value;
}

function completionDate(task: Task): string | null {
  return task.completed_at ? localDateStr(new Date(task.completed_at)) : null;
}

function wasCompletedOnDay(task: Task, date: string): boolean {
  if (task.status !== 'done') return false;
  const completed = completionDate(task);
  return completed == null ? date <= localDateStr(new Date()) : completed <= date;
}

export default function SelectedDayView({ date, userId }: { date: string; userId: string }) {
  const [groups, setGroups] = useState<DayGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [itemCount, setItemCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      const todayDate = localDateStr(new Date());
      const future = date > todayDate;
      const dayCursor = localDayStart(todayDate, '12:00');
      let dayOffset = 0;
      while (localDateStr(dayCursor) < date && dayOffset < 366) {
        dayCursor.setDate(dayCursor.getDate() + 1);
        dayOffset++;
      }
      const horizonDays = future ? Math.min(31, Math.max(14, dayOffset + 1)) : 1;
      const horizonStart = localDayStart(todayDate);
      const horizonEnd = localDayStart(addCalendarDays(todayDate, horizonDays));
      const selectedStart = localDayStart(date);
      const selectedEnd = localDayStart(addCalendarDays(date, 1));
      const queryEnd = selectedEnd.getTime() > horizonEnd.getTime() ? selectedEnd : horizonEnd;
      const startIso = selectedStart.toISOString();
      const endIso = selectedEnd.toISOString();
      const horizonStartIso = horizonStart.toISOString();
      const queryEndIso = queryEnd.toISOString();

      const [tasksResult, meetingsResult, eventsResult, jobsResult, tripsResult, tripDaysResult, settingsResult, historyResult] = await Promise.all([
        supabase.from('tasks').select('*').eq('user_id', userId).or(future
          ? `status.neq.done,and(completed_at.gte.${startIso},completed_at.lt.${endIso})`
          : `surface_date.eq.${date},due_date.eq.${date},and(completed_at.gte.${startIso},completed_at.lt.${endIso})`
        ).order('order_index', { ascending: true }),
        supabase.from('meetings').select('id,text,kind,status,start_time,planned_date,duration_mins,source,job_id,location_text').eq('user_id', userId).or(future
          ? `start_time.is.null,and(start_time.gte.${horizonStartIso},start_time.lt.${queryEndIso})`
          : `start_time.is.null,and(start_time.gte.${startIso},start_time.lt.${endIso})`
        ),
        supabase.from('calendar_events').select('id,title,start_at,end_at,all_day,location,status').eq('user_id', userId).neq('status', 'cancelled').lt('start_at', future ? queryEndIso : endIso).gt('end_at', future ? horizonStartIso : startIso),
        supabase.from('jobs').select('id,name,client,scheduled_date').eq('user_id', userId),
        supabase.from('trips').select('id,name,start_date,end_date,intent').eq('user_id', userId)
          .lte('start_date', future ? addCalendarDays(queryEndIso.slice(0, 10), 0) : date)
          .gte('end_date', future ? todayDate : date),
        supabase.from('trip_days').select('id,trip_id,date').gte('date', future ? todayDate : date).lt('date', future ? queryEndIso.slice(0, 10) : addCalendarDays(date, 1)),
        supabase.from('user_settings').select('work_start,work_end,work_days').eq('user_id', userId).maybeSingle(),
        supabase.from('tasks').select('text,actual_mins,actual_source,location_text,lat,lng,job_id,created_at,completed_at,estimate_mins,logged_mins,due_today,surface_date,source,intended_time').eq('user_id', userId).eq('status', 'done').not('actual_mins', 'is', null).order('completed_at', { ascending: false }).limit(250),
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

      const allTasks = (tasksResult.data || []) as Task[];
      const allOpenTasks = allTasks.filter((task) => task.status !== 'done');
      const jobs = (jobsResult.data || []) as Array<{ id: string; name: string; client: string | null; scheduled_date: string | null }>;
      const meetings = (meetingsResult.data || []) as Meeting[];
      const calendarEvents = (eventsResult.data || []) as Array<{ start_at: string; end_at: string; title: string; id: string; all_day: boolean; location: string | null }>;
      const settings = settingsResult.data;
      const workStart = typeof settings?.work_start === 'string' && taskMinute(settings.work_start) != null ? settings.work_start : '08:00';
      const workEnd = typeof settings?.work_end === 'string' && taskMinute(settings.work_end) != null ? settings.work_end : '16:00';
      const workDays = Array.isArray(settings?.work_days) && settings.work_days.length
        ? settings.work_days as number[]
        : [1, 2, 3, 4, 5];
      const workStartMins = taskMinute(workStart) ?? 480;
      const workEndMins = taskMinute(workEnd) ?? 960;
      const history: HistoricalTask[] = (historyResult.data || []).map((r: any) => ({
        ...r,
        actual_mins: trainableActualMins(r.actual_mins, r.actual_source) ?? 0,
        actual_source: durationSourceFrom(r.actual_source),
      }));
      const activities = (activitiesResult.data || []) as Array<TravelPresenceStop & {
        fixed_time?: string | null;
        time_type?: string | null;
        location_text?: string | null;
        activity_type?: string | null;
        trip_day_id: string;
      }>;

      const allocationDays: MultiDayAllocationDayInput[] = [];
      const dayData = new Map<string, {
        meetings: Meeting[];
        calendarEvents: typeof calendarEvents;
        travelDisplay: DayObjectCommitment[];
        planningCommitments: Array<{ start: Date; end: Date }>;
      }>();
      for (let offset = 0; offset < horizonDays; offset++) {
        const dayDate = addCalendarDays(todayDate, offset);
        const dayStart = localDayStart(dayDate);
        const dayEnd = localDayStart(addCalendarDays(dayDate, 1));
        const dayMeetings = meetings.filter((meeting) => meeting.start_time
          ? localDateStr(new Date(meeting.start_time)) === dayDate
          : meeting.planned_date ? meeting.planned_date.slice(0, 10) === dayDate : dayDate === todayDate);
        const dayEvents = calendarEvents.filter((event) =>
          new Date(event.end_at).getTime() > dayStart.getTime() &&
          new Date(event.start_at).getTime() < dayEnd.getTime()
        );
        const baseCommitments = buildDayCommitments({ calendarEvents: dayEvents, meetings: dayMeetings });
        const planStart = dayDate === todayDate && new Date().getTime() > localDayStart(dayDate, workStart).getTime()
          ? new Date()
          : localDayStart(dayDate, workStart);
        const isWorkDay = workDays.includes(planStart.getDay()) && workEndMins > workStartMins;
        const fixedTaskCommitments = allOpenTasks
          .filter((task) => {
            if (taskMinute(task.intended_time) == null) return false;
            const surfaceDate = task.surface_date?.slice(0, 10);
            const dueDate = task.due_date?.slice(0, 10);
            const fixedDate = surfaceDate
              ? surfaceDate >= todayDate ? surfaceDate : todayDate
              : dueDate && dueDate >= todayDate ? dueDate : todayDate;
            return fixedDate === dayDate && task.estimate_mins > 0;
          })
          .map((task) => {
            const [hour, minute] = task.intended_time!.split(':').map(Number);
            const taskStart = new Date(planStart.getFullYear(), planStart.getMonth(), planStart.getDate(), hour, minute);
            return { start: taskStart, end: new Date(taskStart.getTime() + Math.max(0, task.estimate_mins - task.logged_mins) * 60000) };
          });
        const untimedManualMins = dayMeetings
          .filter((meeting) => meeting.source !== 'outlook' && !meeting.start_time && !meeting.planned_date)
          .reduce((total, meeting) => total + Math.max(0, meeting.duration_mins || 0), 0);
        const availability = computeAvailability({
          now: planStart,
          workStartMins,
          workEndMins,
          isWorkDay,
          commitments: [...baseCommitments, ...fixedTaskCommitments],
        });

        const dayTripDays = tripDays.filter((tripDay) => tripDay.date === dayDate);
        const dayActivities = activities.filter((activity) => dayTripDays.some((tripDay) => tripDay.id === activity.trip_day_id));
        const travelDisplay: DayObjectCommitment[] = [];
        const travelPlanning: Array<{ start: Date; end: Date }> = [];
        for (const tripDay of dayTripDays) {
          const trip = trips.find((item) => item.id === tripDay.trip_id);
          if (!trip) continue;
          const projection = deriveTravelDayCommitments(
            dayActivities.filter((activity) => activity.trip_day_id === tripDay.id),
            dayDate,
            trip.id,
            { includeCompleted: dayDate < todayDate }
          );
          travelDisplay.push(...projection.display);
          travelPlanning.push(...projection.planning);
        }
        const travelProjection = deriveDayTravelProjection({
          stops: dayActivities,
          minutesLeftInWorkWindow: isWorkDay ? Math.max(0, workEndMins - Math.max(workStartMins, planStart.getHours() * 60 + planStart.getMinutes())) : 0,
          fullWorkWindowMins: Math.max(0, workEndMins - workStartMins),
          availableTaskMins: Math.max(0, availability.availableMinutes - untimedManualMins),
        });
        const reservedMins = Math.max(
          0,
          untimedManualMins + availability.availableMinutes - untimedManualMins - travelProjection.taskCapacity
        );
        const planningCommitments = [...baseCommitments, ...travelPlanning];
        allocationDays.push({ date: dayDate, commitments: planningCommitments, reservedMins });
        dayData.set(dayDate, { meetings: dayMeetings, calendarEvents: dayEvents, travelDisplay, planningCommitments });
      }

      // If the user navigates beyond the active allocation horizon, still load
      // that date's real commitments. The allocator remains deliberately bounded.
      if (!dayData.has(date)) {
        const dayStart = localDayStart(date);
        const dayEnd = localDayStart(addCalendarDays(date, 1));
        const dayMeetings = meetings.filter((meeting) => meeting.start_time
          ? localDateStr(new Date(meeting.start_time)) === date
          : meeting.planned_date ? meeting.planned_date.slice(0, 10) === date : date === todayDate);
        const dayEvents = calendarEvents.filter((event) =>
          new Date(event.end_at).getTime() > dayStart.getTime() &&
          new Date(event.start_at).getTime() < dayEnd.getTime()
        );
        const baseCommitments = buildDayCommitments({ calendarEvents: dayEvents, meetings: dayMeetings });
        const dayTripDays = tripDays.filter((tripDay) => tripDay.date === date);
        const dayActivities = activities.filter((activity) => dayTripDays.some((tripDay) => tripDay.id === activity.trip_day_id));
        const travelDisplay: DayObjectCommitment[] = [];
        const travelPlanning: Array<{ start: Date; end: Date }> = [];
        for (const tripDay of dayTripDays) {
          const trip = trips.find((item) => item.id === tripDay.trip_id);
          if (!trip) continue;
          const projection = deriveTravelDayCommitments(dayActivities.filter((activity) => activity.trip_day_id === tripDay.id), date, trip.id, { includeCompleted: date < todayDate });
          travelDisplay.push(...projection.display);
          travelPlanning.push(...projection.planning);
        }
        dayData.set(date, { meetings: dayMeetings, calendarEvents: dayEvents, travelDisplay, planningCommitments: [...baseCommitments, ...travelPlanning] });
      }

      const allocation = future
        ? buildMultiDayAllocation({
            startDate: todayDate,
            now: new Date(),
            horizonDays,
            workDays,
            workStart,
            workEnd,
            tasks: allOpenTasks,
            history,
            days: allocationDays,
          })
        : null;
      const selectedTaskIds = new Set<string>();
      if (future && allocation) {
        for (const task of allOpenTasks) {
          const assignment = allocation.assignments[task.id];
          const eligibleDate = task.surface_date?.slice(0, 10) ||
            (task.due_date && task.due_date >= todayDate ? task.due_date.slice(0, 10) : todayDate);
          if (assignment?.date === date || ((allocation.unallocatedIds.includes(task.id) || !getTaskReadiness(task).ready) && eligibleDate === date)) {
            selectedTaskIds.add(task.id);
          }
        }
      }
      const selectedTasks = future
        ? allOpenTasks.filter((task) => selectedTaskIds.has(task.id))
        : allTasks.filter((task) => {
            const completed = completionDate(task);
            if (task.status === 'done' && (completed ? completed < date : date > todayDate)) return false;
            return task.surface_date?.slice(0, 10) === date ||
              (task.due_date?.slice(0, 10) === date && (!task.surface_date || task.surface_date.slice(0, 10) <= date)) ||
              completed === date;
          });
      const datedJobIds = new Set(selectedTasks.map((task) => task.job_id).filter(Boolean));
      const selectedDayData = dayData.get(date);
      const meetingsForDay = selectedDayData?.meetings ?? [];
      const eventsForDay = selectedDayData?.calendarEvents ?? [];
      const travelDisplay = selectedDayData?.travelDisplay ?? [];
      const livePlan = allocation?.days.find((day) => day.date === date)?.plan ?? null;

      const taskRows: SelectedTaskRow[] = selectedTasks.map((task) => {
        const completedOnViewedDay = task.status === 'done' && completionDate(task) === date;
        const actualClock = completedOnViewedDay && task.completed_at
          ? new Date(task.completed_at).toTimeString().slice(0, 5)
          : task.intended_time;
        return {
          task: {
            ...task,
            intended_time: actualClock,
            ...(completedOnViewedDay ? { surface_date: date } : {}),
          },
          remainingForThis: Math.max(0, (task.estimate_mins || 0) - (task.logged_mins || 0)),
        };
      });
      const dayCommitments: DayObjectCommitment[] = projectCommitments({
        meetings: meetingsForDay,
        calendarEvents: eventsForDay,
      })
        .filter((item) => item.status !== 'cancelled' && item.status !== 'completed' && item.status !== 'no_show')
        .map((item) => {
          const startAt = item.startAt ?? localDayStart(date, '12:00').toISOString();
          return {
            id: item.id,
            title: item.title,
            start_at: startAt,
            end_at: item.endAt ?? startAt,
            all_day: item.allDay,
            href: item.href ?? undefined,
            kind: item.origin === 'dokkit' ? 'meeting' as const : 'calendar' as const,
            status: item.status,
            scheduled: item.scheduled,
            commitmentType: item.kind,
            detail: item.location,
            jobLabel: item.jobId ? jobs.find((job) => job.id === item.jobId)?.name ?? null : null,
          };
        });
      dayCommitments.push(...travelDisplay);
      const daySegments = deriveDayObjectSegments(taskRows, dayCommitments, 0, livePlan ?? undefined, date);
      const allDayItems: DayItem[] = dayCommitments.filter((item) => item.all_day).map((item) => ({
        id: item.id, title: item.title, kind: item.kind === 'calendar' ? 'Calendar' : item.commitmentType === 'appointment' ? 'Appointment' : item.commitmentType === 'call' ? 'Call' : item.commitmentType === 'inspection' ? 'Inspection' : item.commitmentType === 'event' ? 'Event' : item.commitmentType === 'booking' ? 'Booking' : 'Meeting',
        time: 'All day', href: item.href,
      }));
      const anchors = taskRows.filter((row) => isDayAnchorWorkRow(row)).map((row) => ({
        id: `task-${row.task.id}`, title: row.task.text || 'All-day work', kind: 'All-day work',
        time: null, href: row.task.job_id ? `/jobs/${row.task.job_id}` : undefined,
        done: wasCompletedOnDay(row.task, date),
      }));

      const toTaskItem = (row: SelectedTaskRow): DayItem => {
        const plan = livePlan?.byId[row.task.id];
        const projected = plan?.inWindow && plan.projectedStartMs != null
          ? new Date(plan.projectedStartMs)
          : null;
        const time = date > localDateStr(new Date()) && projected
          ? `≈ ${projected.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
          : timeOfDay(row.task.intended_time);
        const completed = completionDate(row.task);
        const completedLater = row.task.status === 'done' && completed != null && completed > date;
        const historicalDone = wasCompletedOnDay(row.task, date);
        const detail = completedLater
          ? 'Completed later'
          : row.task.status === 'done' && completed == null
            ? 'Completion date not recorded'
            : date > localDateStr(new Date()) && plan
              ? plan.inWindow
                ? plan.durationKnown ? plan.fitLabel : `Approx. · ${plan.fitLabel}`
                : `Not placed · ${plan.reason}`
              : historicalDone ? 'Done' : row.task.job_id ? jobs.find((job) => job.id === row.task.job_id)?.name ?? null : null;
        return {
          id: `task-${row.task.id}`,
          title: row.task.text || 'Task',
          kind: 'Task',
          time,
          href: row.task.job_id ? `/jobs/${row.task.job_id}` : undefined,
          detail,
          done: historicalDone,
          approximate: Boolean(projected && plan && !plan.durationKnown),
        };
      };

      const toCommitmentItem = (item: DayObjectCommitment): DayItem => {
        const activity = item.kind === 'travel' ? activities.find((row) => `travel-${row.id}` === item.id) : null;
        const time = !item.scheduled && item.kind === 'meeting'
          ? 'No fixed time'
          : item.all_day ? 'All day' : item.scheduled || new Date(item.start_at).getTime() !== new Date(item.end_at).getTime()
            ? clockLabel(item.start_at)
            : null;
        return {
          id: item.id,
          title: item.title,
          kind: item.kind === 'travel' ? 'Travel stop' : item.kind === 'meeting' ? (item.commitmentType === 'appointment' ? 'Appointment' : item.commitmentType === 'call' ? 'Call' : item.commitmentType === 'inspection' ? 'Inspection' : item.commitmentType === 'event' ? 'Event' : item.commitmentType === 'booking' ? 'Booking' : 'Meeting') : 'Calendar',
          time,
          detail: activity?.location_text || (activity?.job_id ? jobs.find((job) => job.id === activity.job_id)?.name : null) || item.jobLabel || (item.kind === 'travel' ? 'Trip stop' : null),
          href: item.href,
          done: item.status === 'done' || item.status === 'completed',
        };
      };

      const groups: DayGroup[] = [];
      const overnight = daySegments.find((segment) => segment.id === 'overnight');
      const morning = daySegments.find((segment) => segment.id === 'morning');
      const periods = DAY_SEGMENTS.filter((segment) => segment.id !== 'overnight').map((period) => {
        const segment = daySegments.find((item) => item.id === period.id);
        const rows = [...(period.id === 'morning' ? overnight?.rows ?? [] : []), ...(segment?.rows ?? [])];
        const commitments = [...(period.id === 'morning' ? overnight?.commitments ?? [] : []), ...(segment?.commitments ?? [])];
        const entries = [
          ...rows.map((row) => ({ minute: row.task.intended_time ? Number(row.task.intended_time.slice(0, 2)) * 60 + Number(row.task.intended_time.slice(3, 5)) : livePlan?.byId[row.task.id]?.projectedStartMs != null ? new Date(livePlan.byId[row.task.id].projectedStartMs!).getHours() * 60 + new Date(livePlan.byId[row.task.id].projectedStartMs!).getMinutes() : 0, item: toTaskItem(row) })),
          ...commitments.map((item) => ({ minute: commitmentMinute(item.start_at) ?? period.range[0], item: toCommitmentItem(item) })),
        ].sort((a, b) => a.minute - b.minute);
        return { id: period.id, label: period.label, items: entries.map((entry) => entry.item) };
      });
      groups.push(...periods);
      if (allDayItems.length || anchors.length) groups.unshift({ id: 'all-day', label: 'All day', items: [...allDayItems, ...anchors] });
      for (const segment of daySegments.filter((item) => item.range[0] === item.range[1])) {
        const items = [
          ...segment.rows.map(toTaskItem),
          ...segment.commitments.map(toCommitmentItem),
        ];
        if (items.length) groups.push({ id: segment.id, label: segment.label, items });
      }
      const contextItems: DayItem[] = [
        ...jobs.filter((job) => job.scheduled_date === date || datedJobIds.has(job.id)).map((job) => ({
          id: `job-${job.id}`, title: job.name, kind: 'Job', detail: job.client, href: `/jobs/${job.id}`,
        })),
        ...trips.filter((trip) => trip.start_date <= date && trip.end_date >= date).map((trip) => ({ id: `trip-${trip.id}`, title: trip.name || 'Trip', kind: 'Travel', detail: tripDateRange(trip.start_date, trip.end_date), href: `/travel/${trip.id}` })),
      ];
      if (contextItems.length) groups.push({ id: 'context', label: 'Connected work', items: contextItems });
      const count = groups.reduce((sum, group) => sum + group.items.length, 0);
      if (!cancelled) {
        setGroups(groups);
        setItemCount(count);
        setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [date, userId]);

  const today = localDateStr(new Date());
  const relation = date < today ? 'past' : date > today ? 'future' : 'today';
  const label = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <section className="selected-day-view" data-day-relation={relation} aria-label={`Everything scheduled for ${label}`}>
      {!error ? (
        <div className="selected-day-view-summary" aria-live="polite">
          {loading ? 'Loading selected day…' : `${itemCount} item${itemCount === 1 ? '' : 's'}`}
        </div>
      ) : null}
      {error ? <p role="alert" className="empty-state-sub">{error}</p> : null}
      {!loading && !error && itemCount === 0 ? (
        <div className="selected-day-empty">
          <strong>{relation === 'past' ? 'Nothing recorded for this day.' : relation === 'future' ? 'Nothing assigned to this day yet.' : 'Nothing dated for today.'}</strong>
          <p>{relation === 'past' ? 'This is the record of what was assigned to the day.' : relation === 'future' ? 'Items assigned to this date will appear here.' : 'Only items explicitly assigned to this date appear here.'}</p>
        </div>
      ) : null}
      <SkeletonSwap loading={loading} label="Loading selected day" skeleton={<InstrumentLoadingState label="Loading selected day" variant="panel" rows={4} />}>
      <div className="selected-day-view-list" data-testid="selected-day-ledger">
        {groups.map((group) => (
          <section key={group.id} className="selected-day-period" data-period={group.id}>
            <header className="selected-day-period-heading"><h3>{group.label}</h3><span>{group.items.length}</span></header>
            {group.items.map((item) => {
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
          </section>
        ))}
      </div>
      </SkeletonSwap>
    </section>
  );
}
