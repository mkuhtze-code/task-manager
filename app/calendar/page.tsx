'use client';

/**
 * Calendar — the time lens.
 *
 * It reads the same commitments Today sees (Dokkit meetings and synced Outlook
 * events) and shows them as a day timeline, a week timetable or a month grid.
 * The counted-once policy is still the day lens: overlapping blocks merge, a
 * cancelled block drops out, and an Outlook mirror row never counts twice.
 *
 * Provider events are read-only. A Dokkit meeting opens its canonical record.
 */

import './calendar.css';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { fmtMins, timeStringToMinutes } from '@/lib/timeFormat';
import {
  buildDayLens,
  type CalendarLensEvent,
  type CalendarLensItem,
  type CalendarLensMeeting,
} from '@/lib/calendar/lens';
import {
  addDays,
  clockLabel,
  dateKey,
  gridDays,
  parseDateKey,
  shiftView,
  startOfWeek,
  viewLabel,
  type CalendarView,
} from '@/lib/calendar/grid';
import { DayTimeline, MonthGrid, WeekGrid } from '@/components/calendar/CalendarViews';
import CalendarDetail from '@/components/calendar/CalendarDetail';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';

const DEFAULT_WORK_START = '08:00';
const DEFAULT_WORK_END = '16:00';
const VIEWS: Array<{ value: CalendarView; label: string }> = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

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

function byStart(a: CalendarLensItem, b: CalendarLensItem): number {
  return a.startAt.getTime() - b.startAt.getTime() || a.title.localeCompare(b.title);
}

export default function CalendarPage() {
  const [session, setSession] = useState<{ user: { id: string } } | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<CalendarLensEvent[]>([]);
  const [meetings, setMeetings] = useState<CalendarLensMeeting[]>([]);
  const [workStart, setWorkStart] = useState(DEFAULT_WORK_START);
  const [workEnd, setWorkEnd] = useState(DEFAULT_WORK_END);

  const todayKey = useMemo(() => dateKey(new Date()), []);
  const [view, setView] = useState<CalendarView>('day');
  const [anchorKey, setAnchorKey] = useState(() => dateKey(new Date()));
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const requestRef = useRef(0);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const openItem = useCallback((item: CalendarLensItem) => {
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement ? active : null;
    setSelectedKey(item.key);
  }, []);

  const closeDetail = useCallback(() => {
    setSelectedKey(null);
    const trigger = returnFocusRef.current;
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }, []);

  const anchor = useMemo(() => parseDateKey(anchorKey), [anchorKey]);
  const days = useMemo(
    () => gridDays(view, anchor, parseDateKey(todayKey)),
    [view, anchor, todayKey]
  );

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession as { user: { id: string } } | null);
    });
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session as { user: { id: string } } | null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    const request = ++requestRef.current;
    setFetching(true);
    setError(null);

    const visible = gridDays(view, anchor);
    const from = addDays(visible[0].date, -7);
    const to = addDays(visible[visible.length - 1].date, 8);
    const rangeStart = new Date(
      from.getFullYear(),
      from.getMonth(),
      from.getDate()
    ).toISOString();
    const rangeEnd = new Date(to.getFullYear(), to.getMonth(), to.getDate()).toISOString();
    const userId = session.user.id;

    const [settingsResult, eventsResult, meetingsResult] = await Promise.all([
      supabase
        .from('user_settings')
        .select('work_start, work_end')
        .eq('user_id', userId)
        .maybeSingle(),
      // The lens model owns the policy: cancelled blocks drop out, and legacy
      // Outlook mirrors stay out beside the provider event that owns them.
      supabase
        .from('calendar_events')
        .select('id, title, start_at, end_at, all_day, location, description, status')
        .eq('user_id', userId)
        .lt('start_at', rangeEnd)
        .gt('end_at', rangeStart),
      supabase
        .from('meetings')
        .select('id, text, start_time, duration_mins, source, location_text, notes, status')
        .eq('user_id', userId)
        .gte('start_time', rangeStart)
        .lt('start_time', rangeEnd),
    ]);

    if (request !== requestRef.current) return;

    if (eventsResult.error || meetingsResult.error) {
      console.error('[Calendar] commitments unavailable', eventsResult.error ?? meetingsResult.error);
      setError("Calendar couldn't load — tap to retry");
      setFetching(false);
      setLoadedOnce(true);
      return;
    }

    const settings = settingsResult.data as { work_start?: string | null; work_end?: string | null } | null;
    if (settings?.work_start) setWorkStart(settings.work_start);
    if (settings?.work_end) setWorkEnd(settings.work_end);
    setEvents((eventsResult.data ?? []) as CalendarLensEvent[]);
    setMeetings((meetingsResult.data ?? []) as CalendarLensMeeting[]);
    setFetching(false);
    setLoadedOnce(true);
  }, [session, view, anchor]);

  useEffect(() => {
    if (session) load();
  }, [session?.user?.id, load]);

  // A block belongs to the day it sits on, so changing the period closes a
  // detail panel that would otherwise describe a day no longer on screen.
  useEffect(() => {
    setSelectedKey(null);
  }, [view, anchorKey]);

  useEffect(() => {
    if (!selectedKey) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedKey, closeDetail]);

  const workStartMins = timeStringToMinutes(workStart);
  const workEndMins = timeStringToMinutes(workEnd);

  const rows = useMemo(
    () =>
      days.map((day) => {
        const lens = buildDayLens({
          date: day.key,
          events,
          meetings,
          workStartMins,
          workEndMins,
        });
        return {
          day,
          lens,
          items: [...lens.items, ...lens.outsideItems].sort(byStart),
          blockedMins: lens.blockedMins,
        };
      }),
    [days, events, meetings, workStartMins, workEndMins]
  );

  const dayRow = rows.find((row) => row.day.key === anchorKey) ?? rows[0];
  const rail = useMemo(() => {
    const monday = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(monday, index);
      const key = dateKey(date);
      const lens = buildDayLens({
        date: key,
        events,
        meetings,
        workStartMins,
        workEndMins,
      });
      return { key, date, blockedMins: lens.blockedMins };
    });
  }, [anchor, events, meetings, workStartMins, workEndMins]);

  const selectedItem =
    rows.flatMap((row) => row.items).find((item) => item.key === selectedKey) ?? null;
  // A month borrows days from its neighbours to fill whole weeks. The period
  // read names this month, so the borrowed days do not inflate its total.
  const rangeRows = view === 'month' ? rows.filter((row) => row.day.inMonth) : rows;
  const rangeBlocked = rangeRows.reduce((sum, row) => sum + row.blockedMins, 0);
  const rangeCount = rangeRows.reduce((sum, row) => sum + row.items.length, 0);

  function openDay(key: string) {
    setAnchorKey(key);
    setView('day');
  }

  function go(direction: -1 | 1) {
    setAnchorKey(dateKey(shiftView(view, anchor, direction)));
  }

  function goToday() {
    setAnchorKey(dateKey(new Date()));
  }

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

    const tag =
      item.origin === 'calendar' ? (
        <button
          key={item.key}
          type="button"
          className="ins-object-row calendar-row"
          data-experience-object="commitment"
          data-commitment-origin={item.origin}
          onClick={() => openItem(item)}
        >
          {body}
        </button>
      ) : (
        <Link
          key={item.key}
          href={item.href ?? '/meetings'}
          className="ins-object-row calendar-row"
          data-experience-object="commitment"
          data-commitment-origin={item.origin}
        >
          {body}
        </Link>
      );
    return tag;
  }

  if (session && !loadedOnce) {
    return (
      <div className="app-shell calendar-shell">
        <InstrumentLoadingState label="Loading calendar" />
      </div>
    );
  }

  const selectedLabel = dayLabel(anchor);
  const lens = dayRow?.lens;

  return (
    <div className="app-shell calendar-shell" data-surface-root="calendar" data-calendar-view={view}>
      <header className="calendar-header">
        <div className="calendar-header__identity">
          <p className="calendar-kicker">Time lens</p>
          <h1 className="calendar-title">Calendar</h1>
          <p className="calendar-context">{viewLabel(view, anchor)}</p>
        </div>
        <Link className="calendar-return" href="/">
          Today
        </Link>
      </header>

      <div className="calendar-toolbar">
        <div className="calendar-views" role="group" aria-label="Calendar view">
          {VIEWS.map((option) => (
            <button
              key={option.value}
              type="button"
              className="calendar-views__button"
              aria-pressed={view === option.value}
              onClick={() => setView(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="calendar-nav">
          <button
            type="button"
            className="calendar-nav__step"
            aria-label={`Previous ${view}`}
            onClick={() => go(-1)}
          >
            ‹
          </button>
          <button type="button" className="calendar-nav__today" onClick={goToday}>
            Go to today
          </button>
          <button
            type="button"
            className="calendar-nav__step"
            aria-label={`Next ${view}`}
            onClick={() => go(1)}
          >
            ›
          </button>
        </div>
      </div>

      <nav className="calendar-day-rail" aria-label="Days this week">
        {rail.map(({ key, date, blockedMins }) => {
          const loadText = blockedMins ? fmtMins(blockedMins) : 'Free';
          return (
            <button
              key={key}
              type="button"
              aria-label={`${dayLabel(date)}, ${loadText} committed`}
              aria-current={key === anchorKey ? 'date' : undefined}
              onClick={() => openDay(key)}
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

      {view !== 'day' ? (
        <div className="calendar-range-read">
          <p>
            <strong>{fmtMins(rangeBlocked)}</strong> committed ·{' '}
            <strong>{rangeCount}</strong> {rangeCount === 1 ? 'commitment' : 'commitments'}
            {fetching ? <span className="calendar-updating" role="status"> · updating</span> : null}
          </p>
          <p className="calendar-policy">
            Counted once. Overlapping blocks merge. Outlook rows that mirror a sync event stay out.
          </p>
        </div>
      ) : null}

      <div className={`calendar-stage calendar-stage--${view}`}>
        {view === 'day' && dayRow && lens ? (
          <>
            <DayTimeline
              row={dayRow}
              workStartMins={workStartMins}
              workEndMins={workEndMins}
              selectedKey={selectedKey}
              onSelect={openItem}
              now={new Date()}
            />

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
          </>
        ) : null}

        {view === 'week' ? (
          <WeekGrid
            rows={rows}
            workStartMins={workStartMins}
            workEndMins={workEndMins}
            selectedKey={selectedKey}
            onSelect={openItem}
            onOpenDay={(day) => openDay(day.key)}
            now={new Date()}
          />
        ) : null}

        {view === 'month' ? (
          <MonthGrid
            rows={rows}
            selectedKey={selectedKey}
            onSelect={openItem}
            onOpenDay={(day) => openDay(day.key)}
          />
        ) : null}
      </div>

      {view === 'day' && lens?.outsideItems.length ? (
        <section className="calendar-day ins-list-section" aria-label="Outside the workday">
          <header>
            <h2>Outside the workday</h2>
            <span className="calendar-day-count">{lens.outsideItems.length}</span>
          </header>
          <p className="calendar-policy">Listed for the whole day, but not counted in capacity.</p>
          <div className="calendar-list ins-object-list">{lens.outsideItems.map(renderRow)}</div>
        </section>
      ) : null}

      {selectedItem ? (
        <CalendarDetail item={selectedItem} onClose={closeDetail} />
      ) : null}
    </div>
  );
}
