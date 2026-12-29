'use client';

import SharedEmptyState from '@/components/SharedEmptyState';
import { handleRovingListKeys } from '@/lib/desktop/listKeyboard';

/**
 * Meetings overview — Pro / Maybach surface.
 * Same tone as Today; intelligence is conversation → consequence.
 */

import './meetings.css';
import '../surface-hero.css';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import type { Meeting } from '@/lib/meetingTypes';
import type { Job } from '@/lib/jobTypes';
import { fmtMeetingWindow } from '@/lib/meetingUtils';
import { localDateStr } from '@/lib/timeFormat';
import SurfaceDatePicker from '@/components/SurfaceDatePicker';
import { ExperienceFilterBar } from '@/components/ExperienceFilterBar';
import { buildMeetingsSurfaceModel } from '@/lib/meetings/meetingSurface';
import {
  NewMeetingSheet,
  type NewMeetingPayload,
} from '@/components/MeetingSheets';
import AddMeetingSheet from '@/components/meetings/AddMeetingSheet';
import { PopNumber, celebrateSuccess } from '@/lib/ui/motion';
import { authedSend } from '@/lib/authedFetch';
import { commitMeetingCreate } from '@/lib/offline/entityBridges';
import { mutationNotice, retryQueuedMutations } from '@/lib/offline/recovery';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useProRedirect } from '@/hooks/useProRedirect';
import { useNow } from '@/hooks/useNow';
import MeetingObjectLink from '@/components/MeetingObjectLink';
import { useSurfaceReturnState } from '@/hooks/useSurfaceReturnState';
import { registerDesktopPrimaryAction } from '@/lib/captureOpen';
import { signalHelpActivity } from '@/lib/help/activity';
import { MeetingsInstrument } from '@/components/meetings/MeetingsInstrument';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { SearchExpand, SkeletonSwap, VelocityTilt, useToastPresence } from '@/lib/ui/motion';
import VirtualList from '@/components/VirtualList';
import { useSurfaceTransitionAssessment } from '@/hooks/useSurfaceTransitionAssessment';
import SurfaceTransitionPanel from '@/components/transitions/SurfaceTransitionPanel';
import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';

const MEETING_KIND_LABELS: Record<string, string> = {
  appointment: 'Appointment',
  meeting: 'Meeting',
  call: 'Call',
  inspection: 'Inspection',
  event: 'Event',
  booking: 'Booking',
  other: 'Other',
};
function meetingKindLabel(kind: string | null | undefined): string {
  return MEETING_KIND_LABELS[kind ?? 'meeting'] ?? 'Meeting';
}
import { DesktopWorkspaceSlot } from '@/components/DesktopWorkspace';
import MeetingsLandscapeDetail from '@/components/meetings/MeetingsLandscapeDetail';
import { usePhoneLandscape } from '@/hooks/usePhoneLandscape';

type MeetingsListFilter = 'all' | 'upcoming' | 'past';

function fmtDur(mins: number): string {
  if (mins <= 0) return '';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export default function MeetingsHome() {
  const { isDesktop } = useSurfaceMode();
  const { isPhoneLandscape } = usePhoneLandscape();
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  // 15s — live “ends in” stays honest without thrashing the tree
  const now = useNow(15_000);
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticePresence = useToastPresence(Boolean(notice));
  const lastNoticeRef = useRef<string | null>(null);
  if (notice) lastNoticeRef.current = notice;
  const shownNotice = notice ?? lastNoticeRef.current;
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<{ id: string; title: string; start_at: string; end_at: string; all_day: boolean; location: string | null; status: string | null }[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [openActionsByMeeting, setOpenActionsByMeeting] = useState<
    Record<string, number>
  >({});
  const [newMeetingOpen, setNewMeetingOpen] = useState(false);
  const [detailedMeetingOpen, setDetailedMeetingOpen] = useState(false);
  const [detailedMeetingDraft, setDetailedMeetingDraft] = useState('');
  const [undoMeetingId, setUndoMeetingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [listFilter, setListFilter] =
    useState<MeetingsListFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const transitionReview = useTransitionImpactReview();

  useSurfaceReturnState(
    session?.user?.id ? `dokkit.surface-return.${session.user.id}.meetings.v1` : null,
    { listFilter, search, selectedDate },
    (saved) => {
      if (!saved || typeof saved !== 'object') return;
      if (saved.listFilter === 'all' || saved.listFilter === 'upcoming' || saved.listFilter === 'past') {
        setListFilter(saved.listFilter);
      }
      if (typeof saved.search === 'string') setSearch(saved.search);
      if (
        saved.selectedDate === null ||
        (typeof saved.selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.selectedDate))
      ) {
        setSelectedDate(saved.selectedDate);
      }
    },
    !loading,
  );

  const { entitlements, loading: entLoading } = useEntitlements(
    session?.user?.id
  );

  const canMeetings = entitlements.canUseMeetings;

  useEffect(() => {
    if (!canMeetings) return;
    return registerDesktopPrimaryAction('Add meeting', () => setNewMeetingOpen(true));
  }, [canMeetings]);

  useProRedirect(
    !entLoading && Boolean(session),
    canMeetings,
    'meetings'
  );

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, s) => {
        setSession(s);
        if (!s) setLoading(false);
      }
    );

    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session));

    return () => listener.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!session) return;

    setLoading(true);
    setError(null);

    const userId = session.user.id;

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
      setError("Meetings couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const { data: jobRows } = jobResult;
    const { data: eventRows, error: eventError } = eventResult;
    if (eventError) {
      console.warn('[Meetings] external calendar events unavailable', eventError);
      setCalendarEvents([]);
    } else {
      setCalendarEvents((eventRows ?? []) as typeof calendarEvents);
    }

    const openMap: Record<string, number> = {};
    if (actionRows) {
      for (const row of actionRows as {
        meeting_id: string;
        task_id: string | null;
      }[]) {
        if (!row.meeting_id) continue;
        openMap[row.meeting_id] = (openMap[row.meeting_id] ?? 0) + 1;
      }
    }

    setMeetings((meetingRows as Meeting[]) || []);
    setJobs((jobRows as Job[]) || []);
    setOpenActionsByMeeting(openMap);
    setLoading(false);
  }, [session]);

  useEffect(() => {
    if (session) load();
  }, [session?.user?.id, load]);

  // A Help tutorial step opens the full meeting sheet with an example title.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('new') !== '1') return;
    setDetailedMeetingDraft(params.get('draft') ?? '');
    setDetailedMeetingOpen(true);
  }, []);

  async function createMeeting(payload: NewMeetingPayload) {
    if (!canMeetings || !session?.user?.id) return;
    const userId = session.user.id;
    const persist = async () => {
      setSaving(true);
      setError(null);
      setNotice(null);
      setUndoMeetingId(null);
      try {
        const result = await commitMeetingCreate({
          userId,
          fields: {
            text: payload.text, kind: payload.kind, durationMins: payload.durationMins,
            startTime: payload.startTime, plannedDate: payload.plannedDate,
            jobId: payload.jobId, locationText: payload.locationText,
            lat: payload.lat, lng: payload.lng,
            notes: payload.notes || null,
            participants: payload.participants,
          },
        });
        if (result.state === 'failed' || !result.data) {
          console.error('Meeting insert failed', result.error);
          setError(result.error === 'Meetings requires a Dokkit plan' ? 'Meetings requires a Dokkit plan' : "Couldn't record the meeting");
          setNotice(mutationNotice(result, 'The meeting'));
          return false;
        }
        setNewMeetingOpen(false);
        setDetailedMeetingOpen(false);
        celebrateSuccess();
        if (result.state === 'queued') {
          // No server id exists yet, so there is no detail route to open. Try
          // the queue now so a short outage clears without a reload.
          setNotice(mutationNotice(result, 'The meeting'));
          void retryQueuedMutations(userId);
          return true;
        }
        const nowIso = new Date().toISOString();
        const saved: Meeting = {
          id: result.data.id,
          user_id: userId,
          text: payload.text,
          kind: payload.kind,
          status: 'scheduled',
          duration_mins: payload.durationMins,
          start_time: payload.startTime,
          planned_date: payload.plannedDate,
          source: 'manual',
          created_at: nowIso,
          job_id: payload.jobId,
          location_text: payload.locationText,
          lat: payload.lat,
          lng: payload.lng,
          notes: payload.notes || null,
          summary: null,
          details: {},
          updated_at: nowIso,
        };
        setMeetings((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
        signalHelpActivity('meeting');
        setNotice('Meeting added.');
        setUndoMeetingId(saved.id);
        if (isPhoneLandscape) setSelectedMeetingId(saved.id);
        return true;
      } catch (e) {
        console.error('Meeting insert failed', e);
        setError("Couldn't record the meeting");
        return false;
      } finally {
        setSaving(false);
      }
    };
    if (payload.startTime) {
      await transitionReview.reviewBeforeCommit(undefined, {
        operation: 'create', proposalId: `meeting-${Date.now()}`, kind: 'meeting',
        title: payload.text, startAt: payload.startTime, durationMins: payload.durationMins,
        place: payload.locationText,
      }, persist);
      return;
    }
    await persist();
  }

  async function undoMeetingCreate() {
    if (!undoMeetingId) return;
    const id = undoMeetingId;
    setUndoMeetingId(null);
    setNotice(null);
    const result = await authedSend<{ ok?: boolean; deleted?: boolean; error?: string }>(`/api/meetings/${id}`, 'DELETE');
    if (!result.ok || !result.data.deleted) {
      setNotice(result.data.error || "Couldn't undo. Delete the meeting from its page.");
      return;
    }
    setMeetings((current) => current.filter((meeting) => meeting.id !== id));
    if (selectedMeetingId === id) setSelectedMeetingId(null);
    setNotice('Meeting removed.');
  }

  const jobName = useCallback(
    (id: string | null): string | null =>
      id ? jobs.find((j) => j.id === id)?.name ?? null : null,
    [jobs]
  );

  const transitionDay = selectedDate;
  const transitionContext = useSurfaceTransitionAssessment(transitionDay, Boolean(session?.user?.id) && !loading && canMeetings);

  const surface = useMemo(
    () =>
      buildMeetingsSurfaceModel({
        meetings,
        now,
        openActionsByMeeting,
      }),
    [meetings, now, openActionsByMeeting]
  );

  const searchTerm = search.trim().toLowerCase();

  const matchesSearch = useCallback(
    (meeting: Meeting) => {
      if (!searchTerm) return true;
      const job = jobName(meeting.job_id);
      return [meeting.text, meeting.kind, meeting.location_text, meeting.source, job]
        .filter(Boolean)
        .some((value) =>
          String(value).toLowerCase().includes(searchTerm)
        );
    },
    [searchTerm, jobName]
  );

  const filterBucket = useCallback(
    (list: Meeting[]) =>
      list.filter(matchesSearch).filter((meeting) =>
        !selectedDate ||
        Boolean(meeting.start_time && localDateStr(new Date(meeting.start_time)) === selectedDate)
      ),
    [matchesSearch, selectedDate]
  );

  const sections = useMemo(() => {
    const toCloseIds = new Set(surface.toClose.map((meeting) => meeting.id));
    const earlier = surface.past.filter((meeting) => !toCloseIds.has(meeting.id));

    if (listFilter === 'past') {
      const needing = filterBucket(surface.toClose);
      const rest = filterBucket(earlier);
      return [
        needing.length
          ? {
              key: 'to-close',
              title: 'To close',
              lede: 'Past records that are not closed',
              items: needing,
            }
          : null,
        rest.length
          ? {
              key: 'past',
              title: 'Earlier',
              lede: 'Closed records',
              items: rest,
            }
          : null,
      ].filter(Boolean) as {
        key: string;
        title: string;
        lede: string | null;
        items: Meeting[];
      }[];
    }

    if (listFilter === 'upcoming') {
      return [
        {
          key: 'live',
          title: 'Now',
          lede: null as string | null,
          items: filterBucket(surface.live),
        },
        {
          key: 'today',
          title: 'Today',
          lede: surface.todayLoadMins
            ? `${fmtDur(surface.todayLoadMins)} on the clock`
            : null,
          items: filterBucket(surface.today),
        },
        {
          key: 'upcoming',
          title: 'Ahead',
          lede: null,
          items: filterBucket(surface.upcoming),
        },
        {
          key: 'flexible',
          title: 'Unscheduled',
          lede: 'Captured without a fixed time',
          items: filterBucket(surface.flexible),
        },
      ].filter((s) => s.items.length > 0);
    }

    return [
      {
        key: 'live',
        title: 'Happening',
        lede: 'In progress',
        items: filterBucket(surface.live),
      },
      {
        key: 'today',
        title: 'Today',
        lede: surface.todayLoadMins
          ? `${fmtDur(surface.todayLoadMins)} fixed time`
          : null,
        items: filterBucket(surface.today),
      },
      {
        key: 'upcoming',
        title: 'Ahead',
        lede: null,
        items: filterBucket(surface.upcoming),
      },
      {
        key: 'flexible',
        title: 'Unscheduled',
        lede: null,
        items: filterBucket(surface.flexible),
      },
      surface.toClose.length
        ? {
            key: 'to-close',
            title: 'To close',
            lede: `${surface.toClose.length} not closed`,
            items: filterBucket(surface.toClose),
          }
        : null,
      {
        key: 'past',
        title: 'Earlier',
        lede: null,
        items: filterBucket(earlier),
      },
    ].filter(
      (s): s is { key: string; title: string; lede: string | null; items: Meeting[] } =>
        Boolean(s && s.items.length > 0)
    );
  }, [listFilter, surface, filterBucket]);

  const visibleCalendarEvents = useMemo(
    () => calendarEvents.filter((event) => {
      const date = localDateStr(new Date(event.start_at));
      if (selectedDate && date !== selectedDate) return false;
      if (searchTerm && ![event.title, event.location].filter(Boolean).some((value) => String(value).toLowerCase().includes(searchTerm))) return false;
      return true;
    }),
    [calendarEvents, selectedDate, searchTerm]
  );
  const hasVisibleCalendar = listFilter !== 'past' && visibleCalendarEvents.length > 0;
  const totalVisible = sections.reduce((s, sec) => s + sec.items.length, 0) + (hasVisibleCalendar ? visibleCalendarEvents.length : 0);

  const registerMeetings = useMemo(() => {
    const ordered = [...surface.live, ...surface.today, ...surface.upcoming, ...surface.flexible, ...surface.toClose, ...surface.past];
    const seen = new Set<string>();
    return ordered.filter((meeting) => {
      if (seen.has(meeting.id) || !matchesSearch(meeting)) return false;
      seen.add(meeting.id);
      return !selectedDate || Boolean(meeting.start_time && localDateStr(new Date(meeting.start_time)) === selectedDate);
    });
  }, [surface, matchesSearch, selectedDate]);

  const filterCounts = {
    all: meetings.filter((meeting) => meeting.status !== 'cancelled').length,
    upcoming:
      surface.live.length +
      surface.today.length +
      surface.upcoming.length +
      surface.flexible.length,
    past: surface.past.length,
  };


  const selectedMeeting = selectedMeetingId ? meetings.find((meeting) => meeting.id === selectedMeetingId) ?? null : null;

  useEffect(() => {
    if (!isPhoneLandscape || loading || selectedMeetingId) return;
    const first = sections.flatMap((section) => section.items)[0];
    if (first) setSelectedMeetingId(first.id);
  }, [isPhoneLandscape, loading, selectedMeetingId, sections]);

  function renderRow(m: Meeting) {
    const row = surface.rows[m.id];
    return (
      <MeetingObjectLink
        key={m.id}
        meeting={m}
        onSelect={isPhoneLandscape ? (picked) => setSelectedMeetingId(picked.id) : undefined}
        selected={isPhoneLandscape && selectedMeetingId === m.id}
        jobName={jobName(m.job_id)}
        pressure={row?.pressure ?? 'later'}
        phase={row?.phase ?? null}
        openActionCount={row?.openActionCount ?? 0}
        closeReason={row?.closeReason ?? null}
        timeWindow={fmtMeetingWindow(m.start_time, m.duration_mins)}
        relativeLine={row?.relativeLine}
        hasNotes={Boolean(row?.hasNotes)}
        hasSummary={Boolean(row?.hasSummary)}
      />
    );
  }

  if (session && (entLoading || !canMeetings)) {
    return (
      <div className="app-shell">
        <InstrumentLoadingState label="Loading meetings" />
      </div>
    );
  }

  return (
    <div className={`app-shell meetings-shell${isPhoneLandscape ? ' is-phone-landscape' : ''}`} data-surface-root="meetings">
      {isDesktop ? (
        <>
          <DesktopWorkspaceSlot region="navigator">
            <aside className="desk-meetings-register">
              <header className="desk-meetings-register__heading"><span>OBJECT REGISTER</span><strong>Meetings</strong><small>{registerMeetings.length} records in this view</small></header>
              <label className="desk-meetings-register__search"><span>Find a meeting</span><SearchExpand className="search-expand--register" value={search} onChange={setSearch} ariaLabel="Search meetings" placeholder="Title, Job or place" clearLabel="Clear meeting search" /></label>
              <div className="desk-meetings-register__filters" aria-label="Meeting register filters">
                {([['all', 'All', filterCounts.all], ['upcoming', 'Ahead', filterCounts.upcoming], ['past', 'Past', filterCounts.past]] as const).map(([key, label, count]) => <button key={key} type="button" className={listFilter === key ? 'is-active' : ''} aria-pressed={listFilter === key} onClick={() => setListFilter(key)}><strong>{count}</strong><span>{label}</span></button>)}
              </div>
              <div className="desk-meetings-register__date"><span>Day</span><SurfaceDatePicker selectedDate={selectedDate} onChange={setSelectedDate} /></div>
              <nav className="desk-meetings-register__list" aria-label="Meeting records" onKeyDown={handleRovingListKeys}>
                {registerMeetings.length ? <VirtualList
                  items={registerMeetings}
                  getKey={(meeting) => meeting.id}
                  estimateSize={50}
                  renderItem={(meeting) => {
                    const row = surface.rows[meeting.id];
                    return <Link key={meeting.id} href={`/meetings/${meeting.id}`} className="desk-meetings-register__item"><span className="desk-meetings-register__item-copy"><strong>{meeting.text || 'Unnamed meeting'}</strong><small>{fmtMeetingWindow(meeting.start_time, meeting.duration_mins)}{jobName(meeting.job_id) ? ` · ${jobName(meeting.job_id)}` : ''}</small></span><span className="desk-meetings-register__item-meta">{row?.openActionCount ? `${row.openActionCount} open` : meetingKindLabel(meeting.kind)}</span></Link>;
                  }}
                /> : <p className="desk-meetings-register__empty">No meetings match this view. Clear the search or change the filter.</p>}
              </nav>
            </aside>
          </DesktopWorkspaceSlot>
          <DesktopWorkspaceSlot region="inspector">
            <aside className="desk-meetings-overview">
              <header className="desk-meetings-overview__heading"><span>MEETING INTELLIGENCE</span><strong>Follow-through</strong></header>
              <div className="desk-meetings-overview__metrics"><div><strong>{surface.live.length}</strong><span>In progress</span></div><div><strong>{surface.today.length}</strong><span>Today</span></div><div><strong>{surface.upcoming.length + surface.flexible.length}</strong><span>Ahead / unscheduled</span></div><div><strong>{surface.openLoopCount}</strong><span>Open actions</span></div></div>
              <section className="desk-meetings-overview__section"><h2>Time committed today</h2><strong>{fmtDur(surface.todayLoadMins) || 'None'}</strong><p>Fixed meeting time currently on the day</p></section>
              <section className="desk-meetings-overview__section"><h2>Next conversation</h2>{surface.next ? <Link href={`/meetings/${surface.next.id}`}>{surface.next.text || 'Unnamed meeting'}<small>{surface.nextRelative || fmtMeetingWindow(surface.next.start_time, surface.next.duration_mins)}</small></Link> : <p>No upcoming conversation yet. Add a meeting to see it here.</p>}</section>
              <section className="desk-meetings-overview__section"><h2>Open loops</h2><p>{surface.openLoopCount ? `${surface.openLoopCount} actions have not yet been placed into the task ledger.` : 'No unpromoted meeting actions.'}</p></section>
              <SurfaceTransitionPanel assessment={transitionContext.assessment} loading={transitionContext.loading} error={transitionContext.error} day={transitionDay} surface="meetings" />
            </aside>
          </DesktopWorkspaceSlot>
        </>
      ) : null}
      <MeetingsInstrument liveCount={surface.live.length} todayCount={surface.today.length} upcomingCount={surface.upcoming.length} flexibleCount={surface.flexible.length} pastCount={surface.past.length} pulseMeta={surface.pulseMeta || null} pulseAttention={surface.pulseAttention} canCreate={canMeetings} onCreate={() => setNewMeetingOpen(true)} canCapture={isDesktop ? canMeetings : false} />

      <div className="meetings-landscape-shell">
      <div className="meetings-landscape-list">
      {!isDesktop && !loading ? (
        <section className="meeting-pulse" aria-label="Meeting pulse">
          <div className="meeting-pulse__cell">
            <span className="meeting-pulse__label">On the clock</span>
            <strong className="meeting-pulse__value">{fmtDur(surface.todayLoadMins) || 'None'}</strong>
            <small className="meeting-pulse__note">Fixed time today</small>
          </div>
          <div className="meeting-pulse__cell" data-attention={surface.openLoopCount > 0 ? 'true' : undefined}>
            <span className="meeting-pulse__label">Open actions</span>
            <strong className="meeting-pulse__value">{surface.openLoopCount}</strong>
            <small className="meeting-pulse__note">{surface.openLoopCount > 0 ? 'Not in the task ledger' : 'All placed'}</small>
          </div>
          <div className="meeting-pulse__cell">
            <span className="meeting-pulse__label">Next</span>
            <strong className="meeting-pulse__value meeting-pulse__value--text">{surface.next ? surface.next.text || 'Unnamed meeting' : 'No meeting ahead'}</strong>
            <small className="meeting-pulse__note">{surface.next ? surface.nextRelative || fmtMeetingWindow(surface.next.start_time, surface.next.duration_mins) : 'No conversation scheduled'}</small>
          </div>
        </section>
      ) : null}

      {!isDesktop ? <div className="surface-controls surface-controls--instrument" data-surface-controls="meetings">
        {!loading ? <SurfaceDatePicker selectedDate={selectedDate} onChange={setSelectedDate} /> : null}
        <ExperienceFilterBar
            ariaLabel="Meeting filters"
            value={listFilter}
            onChange={setListFilter}
            options={[
              { key: 'all', label: 'All', count: filterCounts.all },
              { key: 'upcoming', label: 'Ahead', count: filterCounts.upcoming },
              { key: 'past', label: 'Past', count: filterCounts.past },
            ]}
          />

        <SearchExpand className="search-expand--surface" inputClassName="surface-search" value={search} onChange={setSearch} ariaLabel="Search meetings" placeholder="Search meetings" clearLabel="Clear meeting search" />
      </div> : null}

      {noticePresence.show && shownNotice ? (
        <p className={`ins-mutation-notice motion-toast${noticePresence.closing ? ' is-closing' : ''}`} role="status" aria-live="polite" data-persistence-notice="meetings">
          {shownNotice}{' '}
          {undoMeetingId ? (
            <button type="button" onClick={() => void undoMeetingCreate()} style={{ minHeight: 36, padding: '4px 10px', marginLeft: 8 }}>
              Undo
            </button>
          ) : null}
        </p>
      ) : null}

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

      <SkeletonSwap loading={loading} label="Loading conversations" skeleton={<InstrumentLoadingState label="Loading conversations" rows={6} />}>
      {meetings.length === 0 && !hasVisibleCalendar ? (
        <SharedEmptyState
          className="meetings-empty"
          title="No conversations yet"
          description="Capture what was said so notes, decisions and actions stay together."
          action={<button type="button" className="btn btn-steel" onClick={() => setNewMeetingOpen(true)}>Add meeting</button>}
        />
      ) : totalVisible === 0 ? (
        <SharedEmptyState
          filtered
          className={search.trim() ? 'search-results-fade' : ''}
          title="Nothing in this view"
          description="No conversation matches this filter, day or search. Clear the search or choose another view."
          action={<button type="button" className="btn btn-steel" onClick={() => { setSearch(''); setListFilter('all'); setSelectedDate(null); }}>Clear filters</button>}
        />
      ) : (
        <div className={`meetings-workspace${search.trim() ? ' search-results-fade' : ''}`}>
          {sections.map((sec) => (
            <section key={sec.key} className="meeting-section ins-list-section" data-section={sec.key}>
              <header>
                <h2 className="meeting-section-title">{sec.title}</h2>
                <PopNumber className="meeting-section-count" value={sec.items.length} />
              </header>
              {sec.lede ? <p className="meeting-section-lede">{sec.lede}</p> : null}
              <VelocityTilt className="meeting-list ins-object-list">{sec.items.map(renderRow)}</VelocityTilt>
            </section>
          ))}
          {hasVisibleCalendar ? (
            <section className="meeting-section ins-list-section" aria-label="External calendar commitments">
              <header>
                <h2 className="meeting-section-title">External calendar</h2>
                <PopNumber className="meeting-section-count" value={visibleCalendarEvents.length} />
              </header>
              <p className="meeting-section-lede">Provider-owned · read-only in Dokkit</p>
              <VelocityTilt className="meeting-list ins-object-list">
                {visibleCalendarEvents.map((event) => {
                  const start = new Date(event.start_at);
                  const end = new Date(event.end_at);
                  const time = event.all_day ? 'All day' : start.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' · ' + end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                  return (
                    <div key={'calendar:' + event.id} className="meeting-row surface-object" data-commitment-origin="provider" data-kind="event">
                      <div className="surface-object__main">
                        <div className="surface-object__identity">{event.title || 'Calendar event'}</div>
                        <div className="surface-object__glance">{time}{event.location ? ' · ' + event.location : ''}</div>
                      </div>
                      <span className="meeting-source-tag">External</span>
                    </div>
                  );
                })}
              </VelocityTilt>
            </section>
          ) : null}
        </div>
      )}
      </SkeletonSwap>

      {!isDesktop ? <SurfaceTransitionPanel assessment={transitionContext.assessment} loading={transitionContext.loading} error={transitionContext.error} day={transitionDay} surface="meetings" /> : null}
      </div>
      {isPhoneLandscape ? (
        selectedMeeting ? (
          <MeetingsLandscapeDetail
            key={selectedMeeting.id}
            meeting={selectedMeeting}
            jobs={jobs}
            onUpdated={(updated) => setMeetings((current) => current.map((item) => item.id === updated.id ? updated : item))}
          />
        ) : (
          <aside className="meetings-landscape-detail meetings-landscape-detail--empty" aria-label="Selected meeting details" data-testid="meetings-landscape-detail">
            <p>Select a meeting on the left to see its details here.</p>
          </aside>
        )
      ) : null}
      </div>

      {transitionReview.dialog}
      {newMeetingOpen ? (
        <AddMeetingSheet
          saving={saving}
          initialDate={selectedDate ?? undefined}
          onClose={() => setNewMeetingOpen(false)}
          onCreate={createMeeting}
          onMoreOptions={() => { setNewMeetingOpen(false); setDetailedMeetingOpen(true); }}
        />
      ) : null}
      {detailedMeetingOpen ? (
        <NewMeetingSheet
          saving={saving}
          jobs={jobs}
          initialText={detailedMeetingDraft}
          initialDate={selectedDate ?? undefined}
          onClose={() => setDetailedMeetingOpen(false)}
          onCreate={createMeeting}
        />
      ) : null}

    </div>
  );
}
