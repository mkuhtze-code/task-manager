'use client';

/**
 * Meetings overview — Pro / Maybach surface.
 * Same tone as Today; intelligence is conversation → consequence.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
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
import { authedFetch } from '@/lib/authedFetch';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useProRedirect } from '@/hooks/useProRedirect';
import { useNow } from '@/hooks/useNow';
import MeetingObjectLink from '@/components/MeetingObjectLink';
import { useSurfaceReturnState } from '@/hooks/useSurfaceReturnState';
import { registerDesktopPrimaryAction } from '@/lib/captureOpen';
import { MeetingsInstrument } from '@/components/meetings/MeetingsInstrument';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useSurfaceTransitionAssessment } from '@/hooks/useSurfaceTransitionAssessment';
import SurfaceTransitionPanel from '@/components/transitions/SurfaceTransitionPanel';
import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';

type MeetingsListFilter = 'all' | 'upcoming' | 'past';

function fmtDur(mins: number): string {
  if (mins <= 0) return '';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export default function MeetingsHome() {
  const router = useRouter();
  // 15s — live “ends in” stays honest without thrashing the tree
  const now = useNow(15_000);
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<{ id: string; title: string; start_at: string; end_at: string; all_day: boolean; location: string | null; status: string | null }[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [openActionsByMeeting, setOpenActionsByMeeting] = useState<
    Record<string, number>
  >({});
  const [newMeetingOpen, setNewMeetingOpen] = useState(false);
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
    return registerDesktopPrimaryAction('Record', () => setNewMeetingOpen(true));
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

    const { data: meetingRows, error: meetingErr } = await supabase
      .from('meetings')
      .select('*')
      .eq('user_id', userId)
      .neq('source', 'outlook')
      .order('created_at', { ascending: false });

    if (meetingErr) {
      console.error(meetingErr);
      setError("Meetings couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const { data: jobRows } = await supabase
      .from('jobs')
      .select('*')
      .eq('user_id', userId);

    // Provider-owned calendar events stay read-only and retain their provider
    // identity. Legacy Outlook meeting mirrors are excluded above to prevent
    // showing the same commitment twice.
    const calendarStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const calendarEnd = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const { data: eventRows, error: eventError } = await supabase
      .from('calendar_events')
      .select('id,title,start_at,end_at,all_day,location,status')
      .eq('user_id', userId)
      .neq('status', 'cancelled')
      .lt('start_at', calendarEnd)
      .gt('end_at', calendarStart)
      .order('start_at', { ascending: true });
    if (eventError) {
      console.warn('[Meetings] external calendar events unavailable', eventError);
      setCalendarEvents([]);
    } else {
      setCalendarEvents((eventRows ?? []) as typeof calendarEvents);
    }

    const openMap: Record<string, number> = {};
    try {
      const { data: actionRows } = await supabase
        .from('meeting_actions')
        .select('meeting_id, task_id')
        .eq('user_id', userId)
        .is('task_id', null);

      if (actionRows) {
        for (const row of actionRows as {
          meeting_id: string;
          task_id: string | null;
        }[]) {
          if (!row.meeting_id) continue;
          openMap[row.meeting_id] = (openMap[row.meeting_id] ?? 0) + 1;
        }
      }
    } catch (e) {
      console.warn('[Meetings] open actions unavailable', e);
    }

    setMeetings((meetingRows as Meeting[]) || []);
    setJobs((jobRows as Job[]) || []);
    setOpenActionsByMeeting(openMap);
    setLoading(false);
  }, [session]);

  useEffect(() => {
    if (session) load();
  }, [session?.user?.id, load]);

  async function createMeeting(payload: NewMeetingPayload) {
    if (!canMeetings) return;
    const persist = async () => {
      setSaving(true);
      setError(null);
      try {
        const json = await authedFetch('/api/meetings', {
          text: payload.text, kind: payload.kind, durationMins: payload.durationMins,
          startTime: payload.startTime, jobId: payload.jobId, locationText: payload.locationText,
          lat: payload.lat, lng: payload.lng, notes: payload.notes,
        });
        if (!json.id) {
          console.error('Meeting insert failed', json);
          setError(json.error === 'Meetings requires a Dokkit plan' ? 'Meetings requires a Dokkit plan' : "Couldn't record the meeting");
          return false;
        }
        setNewMeetingOpen(false);
        router.push(`/meetings/${json.id}`);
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
    if (listFilter === 'past') {
      const needing = filterBucket(surface.pastNeedingFollowUp);
      const rest = filterBucket(
        surface.past.filter(
          (m) => !surface.pastNeedingFollowUp.some((x) => x.id === m.id)
        )
      );
      return [
        needing.length
          ? {
              key: 'follow-up',
              title: 'Needs follow-up',
              lede: 'Still open from earlier conversations',
              items: needing,
            }
          : null,
        rest.length
          ? {
              key: 'past',
              title: 'Earlier',
              lede: 'What was said stays available',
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
      surface.pastNeedingFollowUp.length
        ? {
            key: 'follow-up',
            title: 'Needs follow-up',
            lede: `${surface.openLoopCount} open`,
            items: filterBucket(surface.pastNeedingFollowUp),
          }
        : null,
      {
        key: 'past',
        title: 'Earlier',
        lede: null,
        items: filterBucket(
          surface.past.filter(
            (m) =>
              !surface.pastNeedingFollowUp.some((x) => x.id === m.id)
          )
        ),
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

  const filterCounts = {
    all: meetings.filter((meeting) => meeting.status !== 'cancelled').length,
    upcoming:
      surface.live.length +
      surface.today.length +
      surface.upcoming.length +
      surface.flexible.length,
    past: surface.past.length,
  };


  function renderRow(m: Meeting) {
    const row = surface.rows[m.id];
    return (
      <MeetingObjectLink
        key={m.id}
        meeting={m}
        jobName={jobName(m.job_id)}
        pressure={row?.pressure ?? 'later'}
        openActionCount={row?.openActionCount ?? 0}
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
    <div className="app-shell meetings-shell" data-surface-root="meetings">
      <MeetingsInstrument liveCount={surface.live.length} todayCount={surface.today.length} upcomingCount={surface.upcoming.length} flexibleCount={surface.flexible.length} pulseMeta={surface.pulseMeta || null} pulseAttention={surface.pulseAttention} canRecord={canMeetings} onRecord={() => setNewMeetingOpen(true)} />

      <div className="surface-controls surface-controls--instrument" data-surface-controls="meetings">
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

        <input className="surface-search" type="search" aria-label="Search meetings" placeholder="Search meetings" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>

      <SurfaceTransitionPanel assessment={transitionContext.assessment} loading={transitionContext.loading} error={transitionContext.error} day={transitionDay} surface="meetings" />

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

      {loading ? (
        <InstrumentLoadingState label="Loading conversations" />
      ) : meetings.length === 0 && !hasVisibleCalendar ? (
        <div className="empty-state meetings-empty ins-surface-state ins-surface-state--empty"><span className="ins-surface-state__mark" aria-hidden="true" />
          <div className="empty-state-title">No conversations yet</div>
          <div className="empty-state-sub">
            Notes, decisions, and follow-up in one place.
          </div>
        </div>
      ) : totalVisible === 0 ? (
        <div className="empty-state ins-surface-state ins-surface-state--filtered"><span className="ins-surface-state__mark" aria-hidden="true" /><div className="empty-state-title">Nothing in this view</div>
          <div className="empty-state-sub">
            Try another filter, or clear search.
          </div>
        </div>
      ) : (
        <div className="meetings-workspace">
          {sections.map((sec) => (
            <section key={sec.key} className="meeting-section ins-list-section">
              <header className="meeting-section-header">
                <h2 className="meeting-section-title">{sec.title}</h2>
                {sec.lede ? (
                  <p className="meeting-section-lede">{sec.lede}</p>
                ) : null}
              </header>
              <div className="meeting-list ins-object-list">{sec.items.map(renderRow)}</div>
            </section>
          ))}
          {hasVisibleCalendar ? (
            <section className="meeting-section ins-list-section" aria-label="External calendar commitments">
              <header className="meeting-section-header">
                <h2 className="meeting-section-title">External calendar</h2>
                <p className="meeting-section-lede">Provider-owned · read-only in Dokkit</p>
              </header>
              <div className="meeting-list ins-object-list">
                {visibleCalendarEvents.map((event) => {
                  const start = new Date(event.start_at);
                  const end = new Date(event.end_at);
                  const time = event.all_day ? 'All day' : start.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' · ' + end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                  return (
                    <div key={'calendar:' + event.id} className="meeting-row surface-object" data-commitment-origin="provider">
                      <div className="surface-object__main">
                        <div className="surface-object__identity">{event.title || 'Calendar event'}</div>
                        <div className="surface-object__glance">{time}{event.location ? ' · ' + event.location : ''}</div>
                      </div>
                      <span className="meeting-source-tag">External</span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      )}

      {transitionReview.dialog}
      {newMeetingOpen ? (
        <NewMeetingSheet
          saving={saving}
          jobs={jobs}
          onClose={() => setNewMeetingOpen(false)}
          onCreate={createMeeting}
        />
      ) : null}


    </div>
  );
}
