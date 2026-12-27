'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import { requestCaptureOpen } from '@/lib/captureOpen';
import { useDissolveGhost } from '@/lib/ui/motion';

type Destination = {
  label: string;
  description: string;
  path: string;
  group: 'Workspace' | 'System';
  keywords: string;
  glyph: string;
};

type RecordResult = {
  label: string;
  description: string;
  path: string;
  group: 'Records';
  kind: 'Job' | 'Meeting' | 'Trip';
  glyph: string;
};

type ActionResult = {
  id: string;
  label: string;
  description: string;
  group: 'Actions';
  keywords: string;
  glyph: string;
  shortcut?: string;
  run: () => void;
};

type LauncherResult = Destination | RecordResult | ActionResult;

function isAction(item: LauncherResult): item is ActionResult {
  return 'run' in item;
}

function formatMeetingStart(startTime: string | null): string | null {
  if (!startTime) return null;
  const parsed = new Date(startTime);
  if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleDateString();
  const clock = /^(\d{1,2}:\d{2})/.exec(startTime.trim());
  return clock ? clock[1] : null;
}

function formatTripDate(value: string | null): string | null {
  if (!value) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (dateOnly) {
    const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleDateString();
}

import { useMotionOrigin } from '@/lib/ui/motion';

const DESTINATIONS: Destination[] = [
  { label: 'Today', description: 'Your day, commitments and available time', path: '/', group: 'Workspace', keywords: 'day plan tasks schedule home', glyph: 'T' },
  { label: 'Incoming', description: 'Review items waiting to be placed', path: '/incoming', group: 'Workspace', keywords: 'inbox capture email approvals', glyph: 'I' },
  { label: 'Jobs', description: 'Projects, work and site activity', path: '/jobs', group: 'Workspace', keywords: 'projects clients sites tasks', glyph: 'J' },
  { label: 'Meetings', description: 'Appointments, decisions and follow-through', path: '/meetings', group: 'Workspace', keywords: 'appointments bookings people actions', glyph: 'M' },
  { label: 'Travel', description: 'Trips, itineraries and daily movement', path: '/travel', group: 'Workspace', keywords: 'trips itinerary commute routes', glyph: 'R' },
  { label: 'Calendar', description: 'Day, week and month calendar', path: '/calendar', group: 'Workspace', keywords: 'schedule events diary', glyph: 'C' },
  { label: 'Analytics', description: 'See how work, time and meetings add up', path: '/analytics', group: 'System', keywords: 'patterns insights history charts', glyph: 'A' },
  { label: 'Connections', description: 'Connected services and integrations', path: '/connections', group: 'System', keywords: 'integrations google calendar drive', glyph: 'C' },
  { label: 'Preferences', description: 'Configure Dokkit and workspace behaviour', path: '/preferences', group: 'System', keywords: 'settings configuration jobs drive', glyph: 'S' },
  { label: 'Account', description: 'Account and plan details', path: '/account', group: 'System', keywords: 'profile billing subscription', glyph: 'A' },
];

const GROUPS = ['Actions', 'Workspace', 'Records', 'System'] as const;

export default function DesktopQuickSwitcher() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const close = useCallback(() => {
    const reduced =
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    setOpen(false);
    if (reduced) {
      setClosing(false);
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setClosing(false);
    }, 150);
  }, []);
  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    },
    []
  );
  const { ref: dialogRef, style: originStyle } = useMotionOrigin<HTMLElement>(() => triggerRef.current, open || closing);
  const [query, setQuery] = useState('');
  const dissolveGhost = useDissolveGhost(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recordResults, setRecordResults] = useState<RecordResult[]>([]);
  const [recordQuery, setRecordQuery] = useState('');
  const [searchingRecords, setSearchingRecords] = useState(false);
  const [recordSearchFailed, setRecordSearchFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const actions = useMemo<ActionResult[]>(() => [
    {
      id: 'action-capture',
      label: 'Capture a thought',
      description: pathname === '/' ? 'Open Capture now' : 'Open Capture on Today',
      group: 'Actions',
      keywords: 'capture new task thought add dock',
      glyph: '+',
      shortcut: 'C',
      run: () => {
        if (pathname === '/') requestCaptureOpen();
        else router.push('/?capture=1');
      },
    },
    {
      id: 'action-complete-task',
      label: 'Complete focused task',
      description: 'Mark the focused or next task done',
      group: 'Actions',
      keywords: 'done complete finish task',
      glyph: '✓',
      shortcut: 'D',
      run: () => window.dispatchEvent(new CustomEvent('dokkit:task-action', { detail: { action: 'complete' } })),
    },
    {
      id: 'action-start-task',
      label: 'Start or stop focused task',
      description: 'Run the timer for the focused task',
      group: 'Actions',
      keywords: 'start stop timer run task',
      glyph: '▶',
      shortcut: 'S',
      run: () => window.dispatchEvent(new CustomEvent('dokkit:task-action', { detail: { action: 'toggle-start' } })),
    },
    {
      id: 'action-shortcuts',
      label: 'Keyboard shortcuts',
      description: 'Open the desktop shortcut guide',
      group: 'Actions',
      keywords: 'help keys keyboard shortcuts guide',
      glyph: '?',
      shortcut: '?',
      run: () => window.dispatchEvent(new Event('dokkit:open-shortcut-help')),
    },
  ], [pathname, router]);

  const filteredActions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return actions;
    return actions.filter((item) =>
      `${item.label} ${item.description} ${item.keywords}`.toLowerCase().includes(needle)
    );
  }, [actions, query]);

  const filteredDestinations = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return DESTINATIONS;
    return DESTINATIONS.filter((item) =>
      `${item.label} ${item.description} ${item.keywords}`.toLowerCase().includes(needle)
    );
  }, [query]);

  const results: LauncherResult[] = useMemo(() => {
    const needle = query.trim();
    if (needle.length < 2) return [...filteredActions, ...filteredDestinations];
    return [...filteredActions, ...filteredDestinations, ...(recordQuery === needle ? recordResults : [])];
  }, [filteredActions, filteredDestinations, query, recordQuery, recordResults]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('dokkit:open-quick-switcher', onOpen);
    return () => window.removeEventListener('dokkit:open-quick-switcher', onOpen);
  }, []);

  useEffect(() => {
    const needle = query.trim();
    if (!open || needle.length < 2) {
      setRecordResults([]);
      setRecordQuery('');
      setSearchingRecords(false);
      setRecordSearchFailed(false);
      return;
    }

    let current = true;
    const timer = window.setTimeout(async () => {
      setSearchingRecords(true);
      setRecordQuery('');
      setRecordSearchFailed(false);
      const { data: userResult, error: userError } = await supabase.auth.getUser();
      if (!current) return;
      const userId = userResult.user?.id;
      if (userError || !userId) {
        setRecordResults([]);
        setRecordQuery(needle);
        setRecordSearchFailed(true);
        setSearchingRecords(false);
        return;
      }

      const pattern = `%${needle.replace(/[%,]/g, ' ').trim()}%`;
      const [jobs, meetings, trips] = await Promise.all([
        supabase.from('jobs').select('id,name').eq('user_id', userId).ilike('name', pattern).order('created_at', { ascending: false }).limit(6),
        supabase.from('meetings').select('id,text,start_time,location_text').eq('user_id', userId).neq('source', 'outlook').ilike('text', pattern).order('created_at', { ascending: false }).limit(6),
        supabase.from('trips').select('id,name,start_date,end_date').eq('user_id', userId).ilike('name', pattern).order('start_date', { ascending: true }).limit(6),
      ]);
      if (!current) return;

      const failed = Boolean(jobs.error || meetings.error || trips.error);
      setRecordSearchFailed(failed);
      setRecordResults([
        ...(jobs.data ?? []).map((job) => ({
          label: job.name?.trim() || 'Unnamed job',
          description: 'Job',
          path: `/jobs/${job.id}`,
          group: 'Records' as const,
          kind: 'Job' as const,
          glyph: 'J',
        })),
        ...(meetings.data ?? []).map((meeting) => ({
          label: meeting.text?.trim() || 'Unnamed meeting',
          description: [formatMeetingStart(meeting.start_time), meeting.location_text].filter(Boolean).join(' · ') || 'Meeting',
          path: `/meetings/${meeting.id}`,
          group: 'Records' as const,
          kind: 'Meeting' as const,
          glyph: 'M',
        })),
        ...(trips.data ?? []).map((trip) => ({
          label: trip.name?.trim() || 'Unnamed trip',
          description: [formatTripDate(trip.start_date), formatTripDate(trip.end_date)].filter(Boolean).join(' – ') || 'Trip',
          path: `/travel/${trip.id}`,
          group: 'Records' as const,
          kind: 'Trip' as const,
          glyph: 'R',
        })),
      ]);
      setRecordQuery(needle);
      setSearchingRecords(false);
    }, 180);

    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => !current);
        return;
      }
      if (open && event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    }
    document.addEventListener('keydown', handleGlobalKeyDown);
    return () => document.removeEventListener('keydown', handleGlobalKeyDown);
  }, [open, close]);

  useEffect(() => {
    if (open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setClosing(false);
      wasOpenRef.current = true;
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(0, results.length - 1)));
  }, [results.length]);

  function navigate(path: string) {
    close();
    if (path !== pathname) router.push(path);
  }

  function selectResult(item: LauncherResult | undefined) {
    if (!item) return;
    if (isAction(item)) {
      close();
      item.run();
      return;
    }
    navigate(item.path);
  }

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === 'Tab') {
      const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input, button:not(:disabled)'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
      return;
    }
    if (event.defaultPrevented) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => Math.max(0, current - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      selectResult(results[activeIndex]);
    }
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => Math.max(0, current - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      selectResult(results[activeIndex]);
    }
  }

  return (
    <>
      <div className="desk-quick-switcher">
        <button
          ref={triggerRef}
          type="button"
          className="desk-quick-switcher__trigger"
          onClick={() => setOpen(true)}
          aria-label="Jump to…"
          title="Jump to… (Ctrl / ⌘ K)"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-keyshortcuts="Control+K Meta+K /"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 5 5" />
          </svg>
          <span>Jump to…</span>
          <kbd>Ctrl / ⌘ K</kbd>
        </button>
      </div>

      {(open || closing) && typeof document !== 'undefined'
        ? createPortal(
        <div
          className="desk-quick-switcher__backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <section ref={dialogRef} style={originStyle} inert={closing || undefined} className={`desk-quick-switcher__dialog search-expand-panel motion-origin ${closing ? 'motion-origin-out' : 'motion-origin-in'}`} role={closing ? undefined : 'dialog'} aria-modal="true" aria-label="Quick navigation" onKeyDown={handleDialogKeyDown}>
            <div className="desk-quick-switcher__search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                <circle cx="10.8" cy="10.8" r="6.8" />
                <path d="m16 16 5 5" />
              </svg>
              {dissolveGhost ? (
                <span key={dissolveGhost.id} className="motion-dissolve-ghost desk-quick-switcher__ghost" aria-hidden="true">
                  {dissolveGhost.text}
                </span>
              ) : null}
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="Search actions, destinations and records"
                aria-label="Search Dokkit"
                aria-controls="desk-quick-switcher-results"
                aria-expanded="true"
                role="combobox"
                aria-autocomplete="list"
              />
            </div>
            <div className={`desk-quick-switcher__list${query.trim() ? ' search-results-fade' : ''}`} id="desk-quick-switcher-results" role="listbox" aria-label="Actions, destinations and records">
              {GROUPS.map((group) => {
                const items = results.filter((item) => item.group === group);
                if (!items.length) return null;
                return (
                  <div key={group}>
                    <div className="desk-quick-switcher__group">{group}</div>
                    {items.map((item) => {
                      const index = results.indexOf(item);
                      const active = index === activeIndex;
                      const key = isAction(item) ? item.id : item.path;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className="desk-quick-switcher__option"
                          data-testid={isAction(item) ? `quick-action-${item.id}` : undefined}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => selectResult(item)}
                        >
                          <span className="desk-quick-switcher__icon" aria-hidden="true">{item.glyph}</span>
                          <span className="desk-quick-switcher__copy">
                            <strong>{item.label}</strong>
                            <small>{item.description}</small>
                          </span>
                          {isAction(item) ? (item.shortcut ? <kbd>{item.shortcut}</kbd> : null) : 'kind' in item ? <kbd>{item.kind}</kbd> : item.path === pathname ? <kbd>Current</kbd> : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              {searchingRecords ? <div className="desk-quick-switcher__empty">Searching Jobs, Meetings and Trips…</div> : null}
              {recordSearchFailed && results.length && !searchingRecords ? (
                <div className="desk-quick-switcher__empty">Some records could not be searched. Try again.</div>
              ) : null}
              {!results.length && !searchingRecords ? (
                <div className="desk-quick-switcher__empty">{recordSearchFailed ? 'Record search is unavailable. Try again.' : 'No actions, destinations or records match this search.'}</div>
              ) : null}
            </div>
            <footer className="desk-quick-switcher__footer">
              <span><kbd>↑</kbd> <kbd>↓</kbd> Select</span>
              <span><kbd>↵</kbd> Open</span>
              <span><kbd>Esc</kbd> Close</span>
              <span><kbd>?</kbd> Shortcuts</span>
            </footer>
          </section>
        </div>,
            document.body
          )
        : null}
    </>
  );
}
