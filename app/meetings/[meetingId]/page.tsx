'use client';

import '../meetings.css';
import { handleRovingListKeys } from '@/lib/desktop/listKeyboard';
import '../../surface-hero.css';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import type {
  Meeting,
  MeetingParticipant,
  MeetingObservation,
  MeetingDecision,
  MeetingAction,
  MeetingMedia,
} from '@/lib/meetingTypes';
import {
  normalizePersonName,
  personAlreadyAdded,
  buildObservationDraft,
  groupMediaByObservation,
  type CapturedMedia,
} from '@/lib/meetingCapture';
import { formatObservationText, type CaptureSpeaker } from '@/lib/communication/speaker';
import { saveMediaBlob, deleteMediaBlob, isMediaRef } from '@/lib/mediaStore';
import { syncMeetingMediaToCloud, deleteCloudMedia } from '@/lib/mediaCloud';
import { stageMeetingVoiceNote } from '@/lib/capture/meetingVoice';
import { fmtMeetingWindow } from '@/lib/meetingUtils';
import { useMeetingMediaCapture } from '@/hooks/useMeetingMediaCapture';
import { useObservationDrafting } from '@/hooks/useObservationDrafting';
import { useNow } from '@/hooks/useNow';
import VirtualList from '@/components/VirtualList';
import MeetingObservations from '@/components/MeetingObservations';
import { TeamItemAction } from '@/components/teams/TeamActionSheet';
import MeetingCaptureDock from '@/components/MeetingCaptureDock';
import VoiceSourceChooser from '@/components/meetings/VoiceSourceChooser';
import { useMeetingVoiceSource } from '@/hooks/useMeetingVoiceSource';
import MeetingExport from '@/components/MeetingExport';
import UpLink from '@/components/instrument/nav/UpLink';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useSelectionHop } from '@/lib/ui/motion';
import DepthSheet from '@/components/instrument/DepthSheet';
import { checkStorageQuota, STORAGE_FULL_MESSAGE, isQuotaErrorMessage } from '@/lib/assertStorageQuota';
import JobFilesPanel from '@/components/JobFilesPanel';
import type { Job } from '@/lib/jobTypes';
import { closeCompletionLoop } from '@/lib/thinking/evidence/closeCompletionLoop';
import { fetchDurationHistory } from '@/lib/thinking/loadDurationHistory';
import { buildClusters, type HistoricalTask } from '@/lib/taskIntelligence';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useProRedirect } from '@/hooks/useProRedirect';
import MeetingsPlanGate from '@/components/MeetingsPlanGate';
import MeetingEditSheet, { type MeetingRevision } from '@/components/meetings/MeetingEditSheet';
import MeetingRecordHero from '@/components/meetings/MeetingRecordHero';
import CommitmentFacts from '@/components/meetings/CommitmentFacts';
import CommitmentOutcomes from '@/components/meetings/CommitmentOutcomes';
import CommitmentRecordPanel from '@/components/meetings/CommitmentRecordPanel';
import CommitmentActionButton from '@/components/meetings/CommitmentActionButton';
import { authedFetch, authedPatch } from '@/lib/authedFetch';
import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { DesktopWorkspaceSlot } from '@/components/DesktopWorkspace';
import {
  buildCommitmentPlan,
  type CommitmentAction,
  type CommitmentPanel,
  type CommitmentTabId,
} from '@/lib/meetings/commitmentDetail';
import { readCommitmentDetails } from '@/lib/meetings/commitmentDetails';
import { findTripMention, resolveTripPlace, type TripLinkInfo } from '@/lib/trips/matchTrip';
import { localDateStr } from '@/lib/timeFormat';
import { useEventTravel } from '@/lib/today/useEventTravel';

type ConnectedTask = { id: string; text: string; status: string };

export default function MeetingDetail() {
  const params = useParams<{ meetingId: string }>();
  const meetingId = params.meetingId;
  const router = useRouter();
  const { isDesktop } = useSurfaceMode();
  const now = useNow(30_000);

  const [session, setSession] = useState<any>(null);
  const { entitlements, loading: entLoading } = useEntitlements(session?.user?.id);
  const canMeetings = entitlements.canUseMeetings;
  useProRedirect(!entLoading && Boolean(session), canMeetings, 'meetings');
  const [history, setHistory] = useState<HistoricalTask[]>([]);
  const clusters = useMemo(() => buildClusters(history), [history]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transitionReview = useTransitionImpactReview();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [editingCommitment, setEditingCommitment] = useState(false);
  const [revisionSaving, setRevisionSaving] = useState(false);
  const [markingDone, setMarkingDone] = useState(false);
  const [jobName, setJobName] = useState<string | null>(null);
  const [linkedTrip, setLinkedTrip] = useState<TripLinkInfo | null>(null);
  const [linkedJob, setLinkedJob] = useState<Job | null>(null);
  const [jobTasks, setJobTasks] = useState<ConnectedTask[]>([]);
  const [siblingMeetings, setSiblingMeetings] = useState<Meeting[]>([]);
  const [allJobs, setAllJobs] = useState<Job[]>([]);
  const [linkingJob, setLinkingJob] = useState(false);
  const [participants, setParticipants] = useState<MeetingParticipant[]>([]);
  const [observations, setObservations] = useState<MeetingObservation[]>([]);
  const [decisions, setDecisions] = useState<MeetingDecision[]>([]);
  const [actions, setActions] = useState<MeetingAction[]>([]);
  const [media, setMedia] = useState<MeetingMedia[]>([]);
  const [notes, setNotes] = useState('');
  const [notesError, setNotesError] = useState<string | null>(null);
  const notesSaveRef = useRef<Promise<boolean> | null>(null);
  const [voiceTextUsed, setVoiceTextUsed] = useState(false);

  const [desktopTab, setDesktopTab] = useState<CommitmentTabId>('record');
  const selectionHop = useSelectionHop(desktopTab);
  const [sheetPanel, setSheetPanel] = useState<CommitmentPanel | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [briefInView, setBriefInView] = useState(true);
  const lastKindRef = useRef<string | null>(null);

  const cap = useMeetingMediaCapture();
  const draft = useObservationDrafting(meetingId);
  const capturingObservation = draft.state.phase === 'open';
  const draftTextRef = useRef(draft.state.text);
  useEffect(() => {
    draftTextRef.current = draft.state.text;
  }, [draft.state.text]);
  const voice = useMeetingVoiceSource({
    onStandard: async () => {
      const m = await cap.captureVoice();
      if (m) draft.addMedia(m);
    },
    onText: (text) => {
      if (draft.state.phase !== 'open') draft.begin();
      const next = [draftTextRef.current.trim(), text.trim()].filter(Boolean).join(' ');
      draft.setText(next);
      draftTextRef.current = next;
      setVoiceTextUsed(true);
    },
  });
  const details = useMemo(() => readCommitmentDetails(meeting?.details), [meeting?.details]);
  const { data: eventTravelData } = useEventTravel({
    meetingId: meeting?.id ?? null,
    enabled: Boolean(meeting?.id && meeting?.start_time),
  });
  const eventTravel = meeting
    ? eventTravelData?.events.find((item) => item.id === `meeting:${meeting.id}`) ?? null
    : null;
  const sameDayStopCount = eventTravelData?.events.length ?? 0;

  const plan = useMemo(
    () =>
      buildCommitmentPlan({
        kind: meeting?.kind ?? 'meeting',
        status: meeting?.status ?? 'scheduled',
        startTime: meeting?.start_time ?? null,
        plannedDate: meeting?.planned_date ?? null,
        durationMins: meeting?.duration_mins ?? 30,
        now,
        details,
        locationText: meeting?.location_text ?? null,
        lat: meeting?.lat ?? null,
        lng: meeting?.lng ?? null,
        participantCount: participants.length,
      }),
    [
      meeting?.kind,
      meeting?.status,
      meeting?.start_time,
      meeting?.planned_date,
      meeting?.duration_mins,
      meeting?.location_text,
      meeting?.lat,
      meeting?.lng,
      details,
      participants.length,
      now,
    ],
  );

  function startObservation() {
    setVoiceTextUsed(false);
    draft.begin();
    setError(null);
  }

  function cancelObservation() {
    for (const m of draft.state.media) {
      if (isMediaRef(m.uri)) void deleteMediaBlob(m.uri);
    }
    if (cap.recording) cap.stopRecording();
    draft.discard();
    setVoiceTextUsed(false);
    setError(null);
  }

  function addObservationPhoto() {
    cap.pickPhoto((m) => draft.addMedia(m));
  }

  function addPhotoShortcut() {
    if (draft.state.phase !== 'open') draft.begin();
    setLogOpen(true);
    cap.pickPhoto((m) => draft.addMedia(m));
  }

  async function toggleObservationVoice() {
    if (cap.recording) {
      cap.stopRecording();
      return;
    }
    if (draft.state.phase !== 'open') draft.begin();
    await voice.requestVoice();
  }

  function removeDraftMedia(index: number) {
    const m = draft.state.media[index];
    if (m && isMediaRef(m.uri)) void deleteMediaBlob(m.uri);
    draft.removeMedia(index);
  }

  async function saveObservation(draftPayload: {
    text: string;
    media: CapturedMedia[];
    speaker?: CaptureSpeaker;
  }) {
    const ok = await addObservation(draftPayload);
    if (ok) {
      draft.complete();
      setVoiceTextUsed(false);
    }
    return ok;
  }

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) setLoading(false);
    });
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(null), 2500);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  useEffect(() => {
    if (!meeting) return;
    const kindKey = meeting.kind ?? 'meeting';
    if (lastKindRef.current === kindKey) return;
    lastKindRef.current = kindKey;
    setDesktopTab(plan.defaultTab);
  }, [meeting, plan.defaultTab]);

  useEffect(() => {
    if (isDesktop || !meeting || loading || entLoading) return;
    const brief = document.getElementById('meeting-brief');
    if (!brief) return;
    if (typeof IntersectionObserver === 'undefined') {
      setBriefInView(false);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setBriefInView(entry.isIntersecting),
      { threshold: 0 },
    );
    observer.observe(brief);
    return () => observer.disconnect();
  }, [isDesktop, meeting, loading, entLoading, plan.kind, plan.phase]);

  const load = useCallback(async (silent = false) => {
    if (!session) return;
    if (!silent) setLoading(true);
    setError(null);
    const userId = session.user.id;

    const { data: m, error: mErr } = await supabase
      .from('meetings')
      .select('*')
      .eq('user_id', userId)
      .eq('id', meetingId)
      .maybeSingle();
    if (mErr || !m) {
      console.error(mErr);
      setError(mErr ? "Couldn't load the meeting" : 'Meeting not found');
      setLoading(false);
      return;
    }
    setMeeting(m as Meeting);
    setNotes(m.notes || '');

    void (async () => {
      let trip: { id: string; name: string; start_date?: string | null; end_date?: string | null } | null = null;
      if (m.trip_id) {
        const { data } = await supabase.from('trips')
          .select('id, name, start_date, end_date')
          .eq('id', m.trip_id).eq('user_id', userId).maybeSingle();
        trip = data;
      } else if ((m.kind ?? 'meeting') === 'booking' || /\btrip\b/i.test(m.text || '')) {
        const { data } = await supabase.from('trips')
          .select('id, name, start_date, end_date')
          .eq('user_id', userId);
        if (Array.isArray(data)) {
          const match = findTripMention(m.text || '', data as Array<{ id: string; name: string; start_date?: string | null; end_date?: string | null }>);
          trip = match ? { ...match } : null;
        }
      }
      if (!trip) {
        setLinkedTrip(null);
        return;
      }
      const [daysResult, staysResult] = await Promise.all([
        supabase.from('trip_days').select('date, base_location_text').eq('trip_id', trip.id).eq('user_id', userId),
        supabase.from('accommodations').select('location_text, check_in_date').eq('trip_id', trip.id).eq('user_id', userId),
      ]);
      const startDate = m.start_time ? localDateStr(new Date(m.start_time)) : (m.planned_date ?? null);
      setLinkedTrip({
        id: trip.id,
        name: trip.name,
        place: resolveTripPlace({
          tripName: trip.name,
          preferredDate: startDate && m.start_time && !Number.isNaN(new Date(m.start_time).getTime()) ? startDate : null,
          tripDays: (daysResult.data ?? []) as Array<{ date?: string | null; base_location_text?: string | null }>,
          accommodations: (staysResult.data ?? []) as Array<{ location_text?: string | null; check_in_date?: string | null }>,
        }),
      });
    })();

    const run = async (table: string) => {
      const { data } = await supabase
        .from(table)
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: false });
      return (data as any[]) || [];
    };

    const [people, obs, dec, act, med] = await Promise.all([
      run('meeting_participants'),
      run('meeting_observations'),
      run('meeting_decisions'),
      run('meeting_actions'),
      supabase
        .from('meeting_media')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('captured_at', { ascending: true })
        .then(({ data }) => (data as MeetingMedia[]) || []),
    ]);

    setParticipants(people as MeetingParticipant[]);
    setObservations(obs as MeetingObservation[]);
    setDecisions(dec as MeetingDecision[]);
    setActions(act as MeetingAction[]);
    setMedia(med);
    setLoading(false);

    const { data: jobRows } = await supabase
      .from('jobs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    const jobsList = (jobRows as Job[]) || [];
    setAllJobs(jobsList);

    if (m.job_id) {
      const job = jobsList.find((j) => j.id === m.job_id) ?? null;
      setLinkedJob(job);
      setJobName(job?.name ?? null);

      const [{ data: taskRows }, { data: sibRows }] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, text, status')
          .eq('job_id', m.job_id)
          .neq('status', 'done')
          .order('order_index', { ascending: true })
          .limit(20),
        supabase
          .from('meetings')
          .select('*')
          .eq('job_id', m.job_id)
          .neq('id', meetingId)
          .order('start_time', { ascending: false })
          .limit(10),
      ]);
      setJobTasks((taskRows as ConnectedTask[]) || []);
      setSiblingMeetings((sibRows as Meeting[]) || []);
    } else {
      setLinkedJob(null);
      setJobName(null);
      setJobTasks([]);
      setSiblingMeetings([]);
    }
  }, [session, meetingId]);

  async function saveCommitmentRevision(revision: MeetingRevision) {
    if (!meeting?.updated_at) {
      setError('This commitment has no revision token. Reload it before editing.');
      return;
    }
    const persist = async () => {
      setRevisionSaving(true);
      setError(null);
      try {
        const result = await authedPatch(`/api/meetings/${meeting.id}`, {
          expectedUpdatedAt: meeting.updated_at, ...revision,
        });
        if (!result.meeting || !result.verified) throw new Error(result.error || 'The commitment save could not be verified.');
        setMeeting(result.meeting as Meeting);
        setNotes(result.meeting.notes || '');
        await load();
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't revise this commitment");
        return false;
      } finally {
        setRevisionSaving(false);
      }
    };
    if (revision.startTime && (revision.status === 'scheduled' || revision.status === 'tentative')) {
      if (meeting.start_time) {
        return await transitionReview.reviewBeforeCommit(undefined, {
          targetId: meeting.id, startAt: revision.startTime,
          durationMins: revision.durationMins, place: revision.locationText, title: revision.text,
        }, persist, '/api/transitions/preview-transfer', { sourceAt: meeting.start_time });
      }
      return await transitionReview.reviewBeforeCommit(undefined, {
        operation: 'create', proposalId: meeting.id, kind: 'meeting',
        title: revision.text || meeting.text, startAt: revision.startTime,
        durationMins: revision.durationMins, place: revision.locationText,
      }, persist);
    }
    return await persist();
  }

  async function linkMeetingTrip(tripId: string | null): Promise<boolean> {
    if (!meeting) return false;
    if (!meeting.updated_at) {
      setError('Reload this commitment before linking a trip.');
      return false;
    }
    try {
      const result = await authedPatch(`/api/meetings/${meeting.id}`, {
        expectedUpdatedAt: meeting.updated_at,
        tripId,
      });
      if (!result.meeting || !result.verified) throw new Error(result.error || 'The trip link could not be verified.');
      setMeeting(result.meeting as Meeting);
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update the trip link");
      return false;
    }
  }

  async function linkJob(jobId: string | null) {
    if (!meeting || !session) return;
    setLinkingJob(true);
    setError(null);
    try {
      if (!meeting.updated_at) throw new Error('Reload this commitment before changing its Job link.');
      const result = await authedPatch(`/api/meetings/${meeting.id}`, {
        expectedUpdatedAt: meeting.updated_at,
        jobId,
      });
      if (!result.meeting || !result.verified) throw new Error(result.error || "Couldn't verify the Job link");
      setMeeting(result.meeting as Meeting);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't update job link");
    } finally {
      setLinkingJob(false);
    }
  }

  useEffect(() => {
    if (session) load();
  }, [session, load]);

  useEffect(() => {
    if (!session?.user?.id) return;
    let cancelled = false;
    fetchDurationHistory(supabase, session.user.id).then((rows) => {
      if (!cancelled) setHistory(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!meeting || !session?.user?.id) return;
    const start = meeting.start_time ? new Date(meeting.start_time).getTime() : NaN;
    const dur = typeof meeting.duration_mins === 'number' ? meeting.duration_mins : 0;
    if (!Number.isFinite(start) || dur < 1) return;
    if (Date.now() < start + dur * 60_000) return;
    const key = `dokkit-meeting-outcome:${meeting.id}`;
    try {
      if (typeof window !== 'undefined' && window.localStorage.getItem(key) === '1') return;
      window.localStorage.setItem(key, '1');
    } catch {
      return;
    }
    const title = (meeting.text || 'Meeting').trim() || 'Meeting';
    closeCompletionLoop({
      userId: session.user.id,
      taskText: title,
      estimateMins: dur,
      measuredMins: dur,
      history,
      clusters,
      hints: {
        estimateMins: dur,
        loggedMins: dur,
        jobId: meeting.job_id ?? null,
      },
    });
  }, [meeting, session?.user?.id, history, clusters]);

  async function saveNotes(): Promise<boolean> {
    if (!meeting) return false;
    if (notes.trim() === (meeting.notes || '')) return true;
    if (notesSaveRef.current) return notesSaveRef.current;
    if (!meeting.updated_at) {
      setNotesError('Reload this commitment before saving notes.');
      return false;
    }
    const request = (async (): Promise<boolean> => {
      try {
        const result = await authedPatch(`/api/meetings/${meeting.id}`, {
          expectedUpdatedAt: meeting.updated_at,
          notes: notes.trim() || null,
        });
        if (!result.meeting || !result.verified) throw new Error(result.error || "Couldn't verify notes");
        setMeeting(result.meeting as Meeting);
        setNotes(result.meeting.notes || '');
        setNotesError(null);
        setError(null);
        return true;
      } catch (e) {
        setNotesError(e instanceof Error ? e.message : "Couldn't save notes");
        return false;
      }
    })();
    notesSaveRef.current = request;
    try {
      return await request;
    } finally {
      notesSaveRef.current = null;
    }
  }

  async function markDone() {
    if (!meeting || markingDone) return;
    if (!meeting.updated_at) {
      setError('Reload this commitment before marking it done.');
      return;
    }
    setMarkingDone(true);
    setError(null);
    try {
      const result = await authedPatch(`/api/meetings/${meeting.id}`, {
        expectedUpdatedAt: meeting.updated_at,
        status: 'completed',
      });
      if (!result.meeting || !result.verified) {
        throw new Error(result.error || 'The done change could not be verified.');
      }
      setMeeting(result.meeting as Meeting);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't mark this commitment done");
    } finally {
      setMarkingDone(false);
    }
  }

  async function addRow(table: string, text: string, textKey = 'text'): Promise<boolean> {
    if (!session || !text.trim()) return false;
    const { error: e } = await supabase.from(table).insert({
      user_id: session.user.id,
      meeting_id: meetingId,
      [textKey]: text.trim(),
    });
    if (e) {
      console.error(e);
      setError("Couldn't save that — try again");
      return false;
    }
    setError(null);
    await load();
    return true;
  }

  async function addParticipant(rawName: string): Promise<boolean> {
    if (!session) return false;
    const name = normalizePersonName(rawName);
    if (!name) return false;
    if (personAlreadyAdded(participants, name)) {
      setError(null);
      return true;
    }
    const { error: e } = await supabase.from('meeting_participants').insert({
      user_id: session.user.id,
      meeting_id: meetingId,
      name,
    });
    if (e) {
      console.error(e);
      setError("Couldn't add that person — try again");
      return false;
    }
    setError(null);
    await load();
    return true;
  }

  async function promoteAction(action: MeetingAction) {
    if (action.task_id) return;
    setError(null);
    try {
      const result = await authedFetch(`/api/meetings/actions/${action.id}/promote`, {});
      if (!result.task?.id || !result.verified) {
        throw new Error(result.error || 'The task promotion could not be verified.');
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add this action to the task ledger.');
    }
  }

  async function addObservation(draftPayload: {
    text: string;
    media: CapturedMedia[];
    speaker?: CaptureSpeaker;
  }): Promise<boolean> {
    if (!session) return false;
    const attributed = formatObservationText(draftPayload.text, draftPayload.speaker ?? 'note');
    const prepared = buildObservationDraft(attributed || draftPayload.text, draftPayload.media);
    if (!prepared) return false;
    setSaving(true);
    setError(null);

    const { data: obs, error: obsErr } = await supabase
      .from('meeting_observations')
      .insert({ user_id: session.user.id, meeting_id: meetingId, text: prepared.text })
      .select('id')
      .single();
    if (obsErr || !obs) {
      console.error(obsErr);
      setError("Couldn't save the observation");
      setSaving(false);
      return false;
    }

    const ok = await insertMediaRows(obs.id, prepared.media);
    if (!ok) setError("Couldn't save part of the observation");

    // A meeting voice note enters the same reviewed Capture pipeline as the
    // web sheet, with the meeting link and original audio reference kept.
    // Failure here is a plain note in the captured item; the observation and
    // audio above are already saved and are never removed.
    const audio = prepared.media.find((item) => item.mediaType === 'audio' && item.uri);
    const voiceText = voiceTextUsed && draftPayload.text.trim().length > 0;
    if (audio || voiceText) {
      try {
        await stageMeetingVoiceNote({
          meetingId,
          meetingLabel: meeting?.text ?? null,
          text: draftPayload.text,
          audio: audio ? { uri: audio.uri, mime: audio.mime, blob: audio.blob } : null,
        });
      } catch (captureError) {
        console.warn('[meeting-voice] capture review staging failed; audio remains saved', captureError);
      }
    }

    setSaving(false);
    await load();
    return true;
  }

  async function insertMediaRows(observationId: string | null, list: CapturedMedia[]): Promise<boolean> {
    if (!session) return false;
    const addBytes = list.reduce((sum, m) => sum + (m.size || 0), 0);
    if (addBytes > 0) {
      const quotaErr = await checkStorageQuota(session.user.id, addBytes);
      if (quotaErr) {
        setError(quotaErr);
        return false;
      }
    }
    let ok = true;
    for (const m of list) {
      let ref = m.uri;
      if (!isMediaRef(ref)) {
        const blob = m.blob ?? (ref.startsWith('blob:') ? await fetch(ref).then((r) => r.blob()) : null);
        if (!blob) {
          console.error('Media bytes unavailable to persist');
          ok = false;
          continue;
        }
        try {
          ref = await saveMediaBlob(blob, { mime: m.mime, size: m.size });
        } catch {
          console.error('Failed to persist local media');
          ok = false;
          continue;
        }
      }
      const { data: mediaRow, error } = await supabase
        .from('meeting_media')
        .insert({
          user_id: session.user.id,
          meeting_id: meetingId,
          observation_id: observationId,
          media_type: m.mediaType,
          local_uri: ref,
          mime_type: m.mime,
          size_bytes: m.size,
          captured_at: m.capturedAt,
          sync_status: 'local_only',
        })
        .select('id')
        .single();
      if (error || !mediaRow) {
        console.error(error);
        if (isQuotaErrorMessage(error?.message)) {
          setError(STORAGE_FULL_MESSAGE);
        }
        ok = false;
      } else {
        void syncMeetingMediaToCloud({
          userId: session.user.id,
          meetingId,
          mediaId: mediaRow.id,
          localUri: ref,
          mimeType: m.mime,
        });
      }
    }
    return ok;
  }

  async function addMediaToObservation(observationId: string, captured: CapturedMedia): Promise<boolean> {
    const ok = await insertMediaRows(observationId, [captured]);
    setError(ok ? null : "Couldn't save the media");
    await load();
    return ok;
  }

  async function saveObservationEdit(
    observationId: string,
    text: string,
    removeMediaIds: string[],
    newMedia: CapturedMedia[]
  ): Promise<boolean> {
    if (!session) return false;
    setSaving(true);
    setError(null);
    const { error: e } = await supabase
      .from('meeting_observations')
      .update({ text })
      .eq('id', observationId)
      .eq('user_id', session.user.id);
    if (e) {
      console.error(e);
      setError("Couldn't save the observation");
      setSaving(false);
      return false;
    }
    await removeMediaByIds(removeMediaIds);
    const ok = await insertMediaRows(observationId, newMedia);
    if (!ok) setError("Couldn't save some of the new media");
    setSaving(false);
    await load();
    return true;
  }

  async function removeMediaByIds(ids: string[]) {
    if (ids.length === 0) return;
    for (const id of ids) {
      const row = media.find((m) => m.id === id);
      if (row?.local_uri) void deleteMediaBlob(row.local_uri);
      if (row?.storage_path) void deleteCloudMedia(row.storage_path);
    }
    const { error } = await supabase
      .from('meeting_media')
      .delete()
      .in('id', ids)
      .eq('user_id', session.user.id);
    if (error) {
      console.error(error);
      setError("Couldn't remove some media");
    }
  }

  async function removeRow(table: string, id: string) {
    if (table === 'meeting_observations') {
      const obsMedia = media.filter((m) => m.observation_id === id);
      for (const m of obsMedia) {
        if (m.local_uri) void deleteMediaBlob(m.local_uri);
        if (m.storage_path) void deleteCloudMedia(m.storage_path);
      }
    }
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) {
      console.error(error);
      setError("Couldn't delete that");
      return;
    }
    await load();
  }

  async function deleteMeeting() {
    if (!meeting) return;
    setSaving(true);
    setError(null);
    for (const m of media) {
      if (m.local_uri) void deleteMediaBlob(m.local_uri);
      if (m.storage_path) void deleteCloudMedia(m.storage_path);
    }
    const { error } = await supabase.from('meetings').delete().eq('id', meeting.id);
    setSaving(false);
    if (error) {
      console.error(error);
      setError("Couldn't delete the meeting");
      throw new Error("Couldn't delete the commitment.");
    }
    router.push('/meetings');
  }

  async function copyReference(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus('Reference copied.');
    } catch {
      setError('Could not copy the reference. Select it and copy it by hand.');
    }
  }

  function openLog() {
    setError(null);
    setLogOpen(true);
  }

  function closeLogSheet() {
    if (
      draft.state.phase === 'open' &&
      !draft.state.text.trim() &&
      draft.state.media.length === 0
    ) {
      cancelObservation();
    }
    setLogOpen(false);
  }

  function openPanel(panel: CommitmentPanel) {
    if (isDesktop) {
      const tab: CommitmentTabId =
        panel === 'record' || panel === 'outcomes' || panel === 'people' ? panel : 'more';
      setDesktopTab(tab);
      window.requestAnimationFrame(() => {
        document.getElementById('commitment-inspector')?.scrollIntoView({ block: 'start' });
      });
      return;
    }
    setSheetPanel(panel);
  }

  function closeSheet() {
    if (sheetPanel === 'notes') void saveNotes();
    setSheetPanel(null);
  }

  function handleAction(action: CommitmentAction) {
    if (action.kind === 'capture') {
      openLog();
      return;
    }
    if (action.kind === 'edit') {
      setEditingCommitment(true);
      return;
    }
    if (action.kind === 'done') {
      void markDone();
      return;
    }
    if (action.kind === 'copy') {
      void copyReference(action.value);
      return;
    }
    if (action.kind === 'panel') {
      openPanel(action.panel);
    }
  }

  if (loading || entLoading) {
    return (
      <div className="app-shell meeting-detail-surface commitment-detail">
        <header className="app-header commitment-topbar ins-detail-instrument ins-detail-instrument--meeting">
          <UpLink href="/meetings" label="Meetings" />
        </header>
        <div className="content commitment-page">
          <InstrumentLoadingState label="Loading commitment" variant="detail" />
        </div>
      </div>
    );
  }

  if (!canMeetings) {
    return <MeetingsPlanGate />;
  }

  if (!meeting) {
    return (
      <div className="app-shell meeting-detail-surface commitment-detail">
        <header className="app-header commitment-topbar ins-detail-instrument ins-detail-instrument--meeting">
          <UpLink href="/meetings" label="Meetings" />
        </header>
        <div className="content commitment-page">
          <p className="ins-detail-state ins-detail-state--error" role="alert">{error || 'Meeting not found'}</p>
          {error ? (
            <button type="button" className="btn-steel commitment-retry" onClick={() => void load()} disabled={saving}>
              Try again
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const mediaByObservation = groupMediaByObservation(media);
  const openActionCount = actions.filter((action) => !action.task_id).length;
  const windowLabel = fmtMeetingWindow(meeting.start_time, meeting.duration_mins);
  const sheetTitle =
    sheetPanel === 'record' ? plan.recordLabel
      : sheetPanel === 'outcomes' ? plan.outcomesLabel
        : sheetPanel === 'people' ? plan.peopleLabel
          : sheetPanel === 'connections' ? 'Connections & files'
            : sheetPanel === 'notes' ? 'Free notes'
              : sheetPanel === 'export' ? 'Share & export'
                : sheetPanel === 'delete' ? 'Delete commitment'
                  : plan.kindLabel;

  const filesNode = linkedJob && session?.user?.id ? (
    <JobFilesPanel jobId={linkedJob.id} userId={session.user.id} variant="meeting" />
  ) : null;

  const exportNode = session?.user?.id ? (
    <MeetingExport
      userId={session.user.id}
      meetingId={meetingId}
      meeting={meeting}
      participants={participants}
      observations={observations}
      decisions={decisions}
      actions={actions}
      jobName={jobName}
      media={media}
    />
  ) : null;

  const observationsNode = (
    <MeetingObservations
      id="meeting-observations"
      title={plan.recordLabel}
      observations={observations}
      mediaByObservation={mediaByObservation}
      saving={saving}
      onSaveObservation={saveObservation}
      onDelete={(id) => void removeRow('meeting_observations', id)}
      onAddMedia={addMediaToObservation}
      onSaveEdit={saveObservationEdit}
      capturing={capturingObservation}
      onStartObservation={startObservation}
      draftText={draft.state.text}
      draftMedia={draft.state.media}
      recording={cap.recording}
      captureError={cap.captureError}
      onTextChange={draft.setText}
      onAddPhoto={addObservationPhoto}
      onToggleVoice={() => void toggleObservationVoice()}
      voiceSourceLabel={voice.sourceLabel}
      onChangeVoiceSource={() => void voice.changeSource()}
      voiceSourceNotice={voice.notice}
      onRemoveDraftMedia={removeDraftMedia}
      onCancelObservation={cancelObservation}
      photoInputRef={cap.photoRef}
      onPhotoInputChange={cap.onPhotoInputChange}
      renderPhotoInput={false}
    />
  );

  const recordMeeting: Meeting = meeting;

  function renderRecordPanel(panel: CommitmentPanel) {
    return (
      <CommitmentRecordPanel
        panel={panel}
        plan={plan}
        meeting={recordMeeting}
        details={details}
        participants={participants}
        decisions={decisions}
        actions={actions}
        observations={observations}
        media={media}
        mediaByObservation={mediaByObservation}
        jobName={jobName}
        linkedJob={linkedJob}
        allJobs={allJobs}
        jobTasks={jobTasks}
        siblingMeetings={siblingMeetings}
        linkingJob={linkingJob}
        userId={session.user.id}
        saving={saving}
        notes={notes}
        notesError={notesError}
        onNotesChange={setNotes}
        onSaveNotes={saveNotes}
        onAddParticipant={addParticipant}
        onRemoveRow={removeRow}
        onAddDecision={async (text) => { await addRow('meeting_decisions', text); }}
        onAddAction={async (text) => { await addRow('meeting_actions', text); }}
        onPromoteAction={promoteAction}
        onLinkJob={linkJob}
        onDelete={deleteMeeting}
        files={filesNode}
        exportPanel={exportNode}
        observationsPanel={observationsNode}
      />
    );
  }

  const moreRows: {
    id: string;
    label: string;
    meta: string;
    panel: CommitmentPanel;
    danger?: boolean;
  }[] = [
    {
      id: 'record',
      label: plan.recordLabel,
      meta: `${observations.length} note${observations.length === 1 ? '' : 's'}${media.length ? ` · ${media.length} media` : ''}`,
      panel: 'record',
    },
    {
      id: 'outcomes',
      label: plan.outcomesLabel,
      meta: `${decisions.length} decision${decisions.length === 1 ? '' : 's'} · ${openActionCount} open action${openActionCount === 1 ? '' : 's'}`,
      panel: 'outcomes',
    },
    ...(!plan.showPeopleInBlock
      ? [{
          id: 'people',
          label: 'People',
          meta: `${participants.length} listed`,
          panel: 'people' as CommitmentPanel,
        }]
      : []),
    {
      id: 'connections',
      label: 'Connections & files',
      meta: linkedJob ? linkedJob.name : 'Job, tasks and files',
      panel: 'connections',
    },
    {
      id: 'notes',
      label: 'Free notes',
      meta: notes.trim() ? 'Saved notes' : 'No notes yet',
      panel: 'notes',
    },
    {
      id: 'export',
      label: 'Share & export',
      meta: 'Export this record',
      panel: 'export',
    },
    {
      id: 'delete',
      label: 'Delete commitment',
      meta: 'Removes the record',
      panel: 'delete',
      danger: true,
    },
  ];

  const primaryAction = plan.nextStep.primary;
  const siblings = siblingMeetings.filter((item) => item.id !== meeting.id);

  return (
    <div
      className={`app-shell meeting-detail-surface commitment-detail${isDesktop ? ' is-desktop' : ' is-phone'}`}
      data-meeting-id={meeting.id}
      data-kind={plan.kind}
      data-phase={plan.phase}
    >
      {isDesktop ? (
        <>
          <DesktopWorkspaceSlot region="navigator">
            <aside className="desk-meeting-navigator commitment-navigator">
              <header className="desk-meeting-navigator__heading">
                <span>COMMITMENT REGISTER</span>
                <strong>Related conversations</strong>
              </header>
              <nav className="desk-meeting-navigator__list" aria-label="Related commitments" onKeyDown={handleRovingListKeys}>
                <VirtualList
                  items={siblings}
                  getKey={(item) => item.id}
                  estimateSize={52}
                  renderItem={(item) => (
                    <Link key={item.id} href={`/meetings/${item.id}`} className={'desk-meeting-navigator__item' + (item.id === meetingId ? ' is-active' : '')} aria-current={item.id === meetingId ? 'page' : undefined}>
                      <strong>{item.text || 'Unnamed meeting'}</strong>
                      <small>{fmtMeetingWindow(item.start_time, item.duration_mins)}</small>
                    </Link>
                  )}
                />
                {siblings.length === 0 ? <p className="desk-meeting-navigator__empty">No related conversations.</p> : null}
              </nav>
              <div className="desk-meeting-navigator__divider" />
              <nav className="desk-meeting-navigator__sections" aria-label="Commitment sections">
                <a href="#meeting-brief">Brief</a>
                <a href="#commitment-facts">{plan.kindBlockTitle}</a>
                <button type="button" onClick={() => setDesktopTab('record')}>{plan.recordLabel}</button>
                <button type="button" onClick={() => setDesktopTab('outcomes')}>{plan.outcomesLabel}</button>
                <button type="button" onClick={() => setDesktopTab('people')}>{plan.peopleLabel}</button>
              </nav>
            </aside>
          </DesktopWorkspaceSlot>
          <DesktopWorkspaceSlot region="inspector">
            <aside className="desk-meeting-inspector commitment-inspector" id="commitment-inspector">
              <header className="desk-meeting-inspector__heading">
                <span>RECORD</span>
                <strong>{plan.kindLabel} record</strong>
              </header>
              <div className="desk-meeting-inspector__tabs commitment-inspector-tabs" data-hop={selectionHop ? 'true' : undefined} role="tablist" aria-label={`${plan.kindLabel} record`}>
                {plan.tabOrder.map((tab) => (
                  <button
                    key={tab.id}
                    id={`commitment-tab-${tab.id}`}
                    data-walkthrough={tab.id === 'record' ? 'meeting-notes-open' : undefined}
                    type="button"
                    role="tab"
                    aria-selected={desktopTab === tab.id}
                    aria-controls="commitment-inspector-panel"
                    className={desktopTab === tab.id ? 'is-active' : ''}
                    onClick={() => setDesktopTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div
                id="commitment-inspector-panel"
                className="desk-meeting-inspector__body commitment-inspector__body meeting-detail-surface"
                role="tabpanel"
                aria-labelledby={`commitment-tab-${desktopTab}`}
              >
                {renderRecordPanel(desktopTab)}
              </div>
            </aside>
          </DesktopWorkspaceSlot>
        </>
      ) : null}

      <header className="app-header commitment-topbar ins-detail-instrument ins-detail-instrument--meeting">
        <UpLink href="/meetings" label="Meetings" />
        <TeamItemAction
          item={{ kind: 'meeting', id: meeting.id, title: meeting.text || 'Meeting' }}
          label="Give commitment to a teammate"
          className="meeting-pill meeting-pill--quiet commitment-team-action"
        />
      </header>

      <div className="content commitment-page">
        <main className="commitment-main">
          {error ? <p className="commitment-error commitment-page-error" role="alert">{error}</p> : null}
          {copyStatus ? <p className="commitment-copied" role="status">{copyStatus}</p> : null}

          <MeetingRecordHero
            title={meeting.text || plan.kindLabel}
            plan={plan}
            windowLabel={windowLabel}
            locationText={meeting.location_text}
            jobName={jobName}
            participants={participants}
            details={details}
            markingDone={markingDone}
            onAction={handleAction}
            onEdit={() => setEditingCommitment(true)}
          />

          <CommitmentFacts
            meeting={meeting}
            plan={plan}
            details={details}
            participants={participants}
            jobName={jobName}
            jobHref={jobName && meeting.job_id ? `/jobs/${meeting.job_id}` : null}
            userId={session.user.id}
            trip={linkedTrip}
            eventTravel={eventTravel}
            eventTravelTimeZone={eventTravelData?.timeZone ?? undefined}
            sameDayStopCount={sameDayStopCount}
            onLinkTrip={linkMeetingTrip}
            onAction={handleAction}
            onEdit={() => setEditingCommitment(true)}
            onPhoto={addPhotoShortcut}
          />


          <CommitmentOutcomes
            plan={plan}
            observations={observations}
            decisions={decisions}
            actions={actions}
            media={media}
            onAction={handleAction}
            onOpenPanel={openPanel}
          />

          {!isDesktop ? (
            <nav className="commitment-more" aria-label="More of this record">
              <header className="commitment-section-head">
                <span className="commitment-kicker">More</span>
                <h2>More of this record</h2>
              </header>
              <ul>
                {moreRows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      data-walkthrough={row.id === 'record' ? 'meeting-notes-open' : undefined}
                      className={`commitment-more-row${row.danger ? ' commitment-more-row--danger' : ''}`}
                      onClick={() => openPanel(row.panel)}
                    >
                      <span className="commitment-more-row__copy">
                        <strong>{row.label}</strong>
                        <small>{row.meta}</small>
                      </span>
                      <span className="commitment-more-row__chevron" aria-hidden="true">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </main>
      </div>

      <input
        ref={cap.photoRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        aria-hidden="true"
        tabIndex={-1}
        onChange={cap.onPhotoInputChange}
      />

      {!isDesktop && !briefInView && primaryAction ? (
        <div className="commitment-mobile-next" role="region" aria-label="Next step">
          <span className="commitment-mobile-next__label">{plan.kindLabel}</span>
          <CommitmentActionButton
            action={primaryAction}
            variant="primary"
            disabled={primaryAction.kind === 'done' && markingDone}
            busyLabel="Marking done…"
            onAction={handleAction}
          />
        </div>
      ) : null}

      {!isDesktop && sheetPanel ? (
        <DepthSheet
          onDismiss={closeSheet}
          title={sheetTitle}
          className="commitment-record-sheet"
        >
          {renderRecordPanel(sheetPanel)}
        </DepthSheet>
      ) : null}

      {logOpen ? (
        <DepthSheet
          onDismiss={closeLogSheet}
          title={plan.captureLabel}
          className="commitment-log-sheet"
        >
          <MeetingCaptureDock
            preset={plan.kind}
            meetingId={meetingId}
            saving={saving}
            recording={cap.recording}
            captureError={cap.captureError}
            draftText={draft.state.text}
            draftMedia={draft.state.media}
            onTextChange={draft.setText}
            onAddPhoto={addObservationPhoto}
            onToggleVoice={() => void toggleObservationVoice()}
            voiceSourceLabel={voice.sourceLabel}
            onChangeVoiceSource={() => void voice.changeSource()}
            voiceSourceNotice={voice.notice}
            onRemoveMedia={removeDraftMedia}
            observationOpen={capturingObservation}
            onBeginObservation={startObservation}
            onSubmitObservation={async (payload) => {
              const ok = await saveObservation(payload);
              if (ok) setLogOpen(false);
              return ok;
            }}
            onSubmitDecision={async (text) => {
              await addRow('meeting_decisions', text);
            }}
            onSubmitAction={async (text) => {
              await addRow('meeting_actions', text);
            }}
            onSubmitAttendee={async (name) => {
              await addParticipant(name);
            }}
          />
        </DepthSheet>
      ) : null}

      {editingCommitment ? (
        <MeetingEditSheet
          meeting={meeting}
          jobs={allJobs}
          saving={revisionSaving}
          onClose={() => setEditingCommitment(false)}
          onSave={saveCommitmentRevision}
        />
      ) : null}
      {voice.chooser ? (
        <VoiceSourceChooser
          options={voice.chooser.options}
          selectedId={voice.chooser.selectedId}
          onChoose={(sourceId, remember) => void voice.choose(sourceId, remember)}
          onCancel={voice.cancelChooser}
        />
      ) : null}
      {transitionReview.dialog}
    </div>
  );
}
