'use client';

/**
 * Calendar — the time lens.
 *
 * This is not a fifth product area. It reads the same commitments Today sees
 * (Dokkit meetings and synced Outlook events) as a day and a week, and states
 * the work time they block once. Provider events are read-only; a Dokkit
 * meeting opens its canonical record.
 */

import './calendar.css';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { fmtMins, localDateStr, timeStringToMinutes } from '@/lib/timeFormat';
import {
  buildDayLens,
  buildWeekLoads,
  type CalendarLensEvent,
  type CalendarLensItem,
  type CalendarLensMeeting,
} from '@/lib/calendar/lens';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';

const DEFAULT_WORK_START = '08:00';
const DEFAULT_WORK_END = '16:00';

function startOfWeek(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const mondayOffset = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - mondayOffset);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function parseDateKey(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function clockLabel(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours >= 12 ? 'p' : 'a';
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour}:${String(minutes).padStart(2, '0')}${suffix}`;
}

function dayLabel(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
}

function shortLabel(date: Date): string {
  return date.toLocaleDateString('en-GB', { weekday: 'short' });
}

function weekLabel(monday: Date, sunday: Date): string {
  const month = sunday.toLocaleDateString('en-GB', { month: 'short' });
  if (monday.getMonth() === sunday.getMonth()) {
    return `${monday.getDate()}–${sunday.getDate()} ${month}`;
  }
  return `${dayLabel(monday)} – ${dayLabel(sunday)}`;
}

function timeLabel(item: CalendarLensItem): string {
  if (item.allDay) return 'All day';
  return `${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`;
}

function contextLabel(item: CalendarLensItem): string {
  const parts = [
    item.readOnly ? 'Outlook' : 'Dokkit meeting',
    item.readOnly ? 'read-only' : null,
    item.status === 'tentative' ? 'Tentative' : null,
    item.location,
  ].filter(Boolean);
  return parts.join(' · ');
}

export default function CalendarLens() {
  const [session, setSession] = useState<{ user: { id: string } } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<CalendarLensEvent[]>([]);
  const [meetings, setMeetings] = useState<CalendarLensMeeting[]>([]);
  const [workStart, setWorkStart] = useState(DEFAULT_WORK_START);
  const [workEnd, setWorkEnd] = useState(DEFAULT_WORK_END);
  const [selectedDate, setSelectedDate] = useState(() => localDateStr(new Date()));

  // The week rail is the week of the day the lens opened on. Moving inside it
  // needs no refetch, so a tap never waits on the network.
  const [weekAnchor] = useState(() => localDateStr(new Date()));
  const weekDates = useMemo(() => {
    const monday = startOfWeek(parseDateKey(weekAnchor));
    return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  }, [weekAnchor]);
  const weekDateKeys = useMemo(() => weekDates.map((date) => localDateStr(date)), [weekDates]);

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession as { user: { id: string } } | null);
      if (!nextSession) setLoading(false);
    });
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session as { user: { id: string } } | null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    const userId = session.user.id;
    const monday = weekDates[0];
    const weekStart = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate()).toISOString();
    const nextMonday = addDays(monday, 7);
    const weekEnd = new Date(
      nextMonday.getFullYear(),
      nextMonday.getMonth(),
      nextMonday.getDate()
    ).toISOString();

    const [settingsResult, eventsResult, meetingsResult] = await Promise.all([
      supabase
        .from('user_settings')
        .select('work_start, work_end')
        .eq('user_id', userId)
        .maybeSingle(),
      // The lens model owns the policy: cancelled blocks drop out, and legacy
      // Outlook mirrors stay out beside the provider event that owns them.
      // Reading them here lets the day state that exclusion instead of hiding it.
      supabase
        .from('calendar_events')
        .select('id, title, start_at, end_at, all_day, location, status')
        .eq('user_id', userId)
        .lt('start_at', weekEnd)
        .gt('end_at', weekStart),
      supabase
        .from('meetings')
        .select('id, text, start_time, duration_mins, source, location_text, status')
        .eq('user_id', userId)
        .gte('start_time', weekStart)
        .lt('start_time', weekEnd),
    ]);

    if (eventsResult.error || meetingsResult.error) {
      console.error('[Calendar] commitments unavailable', eventsResult.error ?? meetingsResult.error);
      setError("Calendar couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const settings = settingsResult.data as { work_start?: string | null; work_end?: string | null } | null;
    if (settings?.work_start) setWorkStart(settings.work_start);
    if (settings?.work_end) setWorkEnd(settings.work_end);
    setEvents((eventsResult.data ?? []) as CalendarLensEvent[]);
    setMeetings((meetingsResult.data ?? []) as CalendarLensMeeting[]);
    setLoading(false);
  }, [session, weekDates]);

  useEffect(() => {
    if (session) load();
  }, [session?.user?.id, load]);

  const workStartMins = timeStringToMinutes(workStart);
  const workEndMins = timeStringToMinutes(workEnd);

  const lens = useMemo(
    () =>
      buildDayLens({
        date: selectedDate,
        events,
        meetings,
        workStartMins,
        workEndMins,
      }),
    [selectedDate, events, meetings, workStartMins, workEndMins]
  );

  const weekLoads = useMemo(
    () =>
      buildWeekLoads({
        dates: weekDateKeys,
        events,
        meetings,
        workStartMins,
        workEndMins,
      }),
    [weekDateKeys, events, meetings, workStartMins, workEndMins]
  );
  const loadByDate = new Map(weekLoads.map((day) => [day.date, day]));

  const selectedLabel = dayLabel(parseDateKey(selectedDate));

  function renderRow(item: CalendarLensItem) {
    const body = (
      <>
        <span className="calendar-row__marker" aria-hidden="true" data-state={item.status} />
        <span className="ins-object-row__main">
          <span className="ins-object-row__top">
            <span className="ins-object-row__identity">{item.title}</span>
            <span className="ins-object-row__glance">
              {timeLabel(item)} · {fmtMins(item.durationMins)}
            </span>
          </span>
          <span className="ins-object-row__context">{contextLabel(item)}</span>
        </span>
        {item.minutes === 0 ? <span className="calendar-row__tag">Not counted</span> : null}
      </>
    );

    if (item.href) {
      return (
        <Link
          key={item.key}
          href={item.href}
          className="ins-object-row calendar-row"
          data-experience-object="commitment"
          data-commitment-origin={item.origin}
        >
          {body}
        </Link>
      );
    }
    return (
      <div
        key={item.key}
        className="ins-object-row calendar-row"
        data-experience-object="commitment"
        data-commitment-origin={item.origin}
      >
        {body}
      </div>
    );
  }

  if (session && loading) {
    return (
      <div className="app-shell calendar-shell">
        <InstrumentLoadingState label="Loading calendar" />
      </div>
    );
  }

  return (
    <div className="app-shell calendar-shell" data-surface-root="calendar">
      <header className="calendar-header">
        <div className="calendar-header__identity">
          <p className="calendar-kicker">Time lens</p>
          <h1 className="calendar-title">Calendar</h1>
          <p className="calendar-context">
            {weekLabel(weekDates[0], weekDates[6])} · {selectedLabel}
          </p>
        </div>
        <Link className="calendar-return" href="/">
          Today
        </Link>
      </header>

      <nav className="calendar-day-rail" aria-label="Days this week">
        {weekDates.map((date) => {
          const key = localDateStr(date);
          const dayLoad = loadByDate.get(key);
          const loadText = dayLoad?.blockedMins ? fmtMins(dayLoad.blockedMins) : 'Free';
          return (
            <button
              key={key}
              type="button"
              aria-label={`${dayLabel(date)}, ${loadText} committed`}
              aria-current={key === selectedDate ? 'date' : undefined}
              onClick={() => setSelectedDate(key)}
            >
              <span className="calendar-day-weekday">{shortLabel(date)}</span>
              <span className="calendar-day-number">{date.getDate()}</span>
              <span className="calendar-day-load">{loadText}</span>
            </button>
          );
        })}
      </nav>

      {error ? (
        <button
          type="button"
          className="recalc-error ins-surface-state ins-surface-state--error ins-surface-state--retry"
          onClick={() => load()}
          aria-live="assertive"
          data-state-action="retry"
        >
          {error}
        </button>
      ) : null}

      <section className="calendar-day ins-list-section" aria-label={`Commitments on ${selectedLabel}`}>
        <header>
          <h2>{selectedLabel}</h2>
          <span className="calendar-day-count">{lens.items.length}</span>
        </header>
        <p className="calendar-read">
          <strong>{fmtMins(lens.blockedMins)}</strong> committed ·{' '}
          <strong>{fmtMins(lens.availableMins)}</strong> left of the {fmtMins(lens.windowMins)} workday
        </p>
        <p className="calendar-policy">
          Counted once. Overlapping blocks merge. Outlook rows that mirror a sync event stay out.
        </p>
        <p className="calendar-origin">
          {lens.providerCount} from Outlook · {lens.meetingCount} Dokkit{' '}
          {lens.meetingCount === 1 ? 'meeting' : 'meetings'}
          {lens.excludedMirrorCount
            ? ` · ${lens.excludedMirrorCount} Outlook ${lens.excludedMirrorCount === 1 ? 'mirror' : 'mirrors'} excluded`
            : ''}
        </p>

        {lens.items.length ? (
          <div className="calendar-list ins-object-list">{lens.items.map(renderRow)}</div>
        ) : (
          <p className="calendar-empty ins-surface-state ins-surface-state--empty">
            No commitments on this day.
          </p>
        )}
      </section>

      {lens.outsideItems.length ? (
        <section className="calendar-day ins-list-section" aria-label="Outside the workday">
          <header>
            <h2>Outside the workday</h2>
            <span className="calendar-day-count">{lens.outsideItems.length}</span>
          </header>
          <p className="calendar-policy">Listed for the whole day, but not counted in capacity.</p>
          <div className="calendar-list ins-object-list">{lens.outsideItems.map(renderRow)}</div>
        </section>
      ) : null}
    </div>
  );
}
