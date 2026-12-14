'use client';

import '../meetings.css';
import '../../surface-hero.css';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import type {
  Contact,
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
import { fmtMeetingWindow } from '@/lib/meetingUtils';
import { useMeetingMediaCapture } from '@/hooks/useMeetingMediaCapture';
import { useObservationDrafting } from '@/hooks/useObservationDrafting';
import MeetingObservations from '@/components/MeetingObservations';
import MeetingCaptureDock from '@/components/MeetingCaptureDock';
import MeetingExport from '@/components/MeetingExport';
import UpLink from '@/components/instrument/nav/UpLink';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { TrashIcon } from '@/components/icons';
import { checkStorageQuota, STORAGE_FULL_MESSAGE, isQuotaErrorMessage } from '@/lib/assertStorageQuota';
import { MeetingConnections } from '@/components/MeetingConnections';
import PillReveal from '@/components/PillReveal';
import MeetingTripPill from '@/components/MeetingTripPill';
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
import MeetingInlineComposer from '@/components/meetings/MeetingInlineComposer';
import { authedFetch, authedPatch } from '@/lib/authedFetch';
import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { DesktopWorkspaceSlot } from '@/components/DesktopWorkspace';
import MeetingNextStep from '@/components/meetings/MeetingNextStep';
import { commitmentShape } from '@/lib/meetings/nextStep';
import {
  cleanJobTimeMins,
  formatJobTimeMins,
  isJobTimeTask,
  meetingHasEnded,
} from '@/lib/meetings/jobTime';
import {
  cleanContactName,
  mailtoHref,
  telHref,
} from '@/lib/meetings/contact';

export default function MeetingDetail({ params }: { params: { meetingId: string } }) {
  const meetingId = params.meetingId;
  const router = useRouter();
  const { isDesktop } = useSurfaceMode();
  const [desktopInspectorTab, setDesktopInspectorTab] = useState<'people' | 'outcomes' | 'context'>('outcomes');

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
  const [linkedJob, setLinkedJob] = useState<Job | null>(null);
  const [jobTasks, setJobTasks] = useState<{ id: string; text: string; status: string }[]>([]);
  const [siblingMeetings, setSiblingMeetings] = useState<Meeting[]>([]);
  const [allJobs, setAllJobs] = useState<Job[]>([]);
  const [linkingJob, setLinkingJob] = useState(false);
  const [participants, setParticipants] = useState<MeetingParticipant[]>([]);
  const [observations, setObservations] = useState<MeetingObservation[]>([]);
  const [decisions, setDecisions] = useState<MeetingDecision[]>([]);
  const [actions, setActions] = useState<MeetingAction[]>([]);
  const [media, setMedia] = useState<MeetingMedia[]>([]);
  const [notes, setNotes] = useState('');
  const [clashRead, setClashRead] = useState<string | null>(null);
  const [jobTimeMins, setJobTimeMins] = useState<number | null>(null);
  const [jobTimeEditing, setJobTimeEditing] = useState(false);
  const [jobTimeDraft, setJobTimeDraft] = useState('');
  const [jobTimeSaving, setJobTimeSaving] = useState(false);
  const [contact, setContact] = useState<Contact | null>(null);
  const [contactEditing, setContactEditing] = useState(false);
  const [contactDraft, setContactDraft] = useState({ name: '', phone: '', email: '' });
  const [contactSaving, setContactSaving] = useState(false);

  const [addingPerson, setAddingPerson] = useState(false);
  const [addingDecision, setAddingDecision] = useState(false);
  const [addingAction, setAddingAction] = useState(false);
  const [promotingActionId, setPromotingActionId] = useState<string | null>(null);
  const [pendingPromoteId, setPendingPromoteId] = useState<string | null>(null);
  const [pendingPromoteDate, setPendingPromoteDate] = useState('');
  const [participantInput, setParticipantInput] = useState('');
  const [decisionInput, setDecisionInput] = useState('');
  const [actionInput, setActionInput] = useState('');

  const cap = useMeetingMediaCapture();
  const draft = useObservationDrafting(meetingId);
  const capturingObservation = draft.state.phase === 'open';

  function startObservation() {
    draft.begin();
    setError(null);
  }

  function cancelObservation() {
    for (const m of draft.state.media) {
      if (isMediaRef(m.uri)) void deleteMediaBlob(m.uri);
    }
    if (cap.recording) cap.stopRecording();
    draft.discard();
    setError(null);
  }

  function addObservationPhoto() {
    cap.pickPhoto((m) => draft.addMedia(m));
  }

  async function toggleObservationVoice() {
    if (cap.recording) {
      cap.stopRecording();
      return;
    }
    const m = await cap.captureVoice();
    if (m) draft.addMedia(m);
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
    if (ok) draft.complete();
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

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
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

    if (m.contact_id) {
      const { data: contactRow } = await supabase
        .from('contacts')
        .select('id,name,phone,email')
        .eq('user_id', userId)
        .eq('id', m.contact_id)
        .maybeSingle();
      setContact((contactRow as Contact) ?? null);
    } else {
      setContact(null);
    }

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

    // Clash read for this meeting's day: does its time overlap another commitment?
    if (m.start_time) {
      const d = new Date(m.start_time);
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
      const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).toISOString();
      const [meetRes, evRes] = await Promise.all([
        supabase
          .from('meetings')
          .select('id, text, start_time, duration_mins')
          .eq('user_id', userId)
          .gte('start_time', dayStart)
          .lt('start_time', dayEnd),
        supabase
          .from('calendar_events')
          .select('title, start_at, end_at')
          .eq('user_id', userId)
          .lt('start_at', dayEnd)
          .gt('end_at', dayStart),
      ]);
      if (meetRes.error || evRes.error) {
        setClashRead(null);
      } else {
        const otherMeetings = ((meetRes.data as any[]) || []).filter((x) => x.id !== meetingId);
        const events = (evRes.data as any[]) || [];
        const start = new Date(m.start_time).getTime();
        const dur = typeof m.duration_mins === 'number' ? m.duration_mins : 0;
        const end = start + dur * 60 * 1000;
        let clash: string | null = null;
        for (const o of otherMeetings) {
          if (!o.start_time) continue;
          const oStart = new Date(o.start_time).getTime();
          const oDur = typeof o.duration_mins === 'number' ? o.duration_mins : 0;
          const oEnd = oStart + oDur * 60 * 1000;
          if (start < oEnd && oStart < end) {
            clash = (o.text || 'Another commitment').trim() || 'Another commitment';
            break;
          }
        }
        if (!clash) {
          for (const e of events) {
            const eStart = new Date(e.start_at).getTime();
            const eEnd = new Date(e.end_at).getTime();
            if (start < eEnd && eStart < end) {
              clash = (e.title || 'An Outlook event').trim() || 'An Outlook event';
              break;
            }
          }
        }
        setClashRead(clash ? `Clashes with ${clash}` : 'No clash on this day');
      }
    } else {
      setClashRead(null);
    }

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

      const [{ data: taskRows }, { data: sibRows }, { data: timeRow }] = await Promise.all([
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
        supabase
          .from('tasks')
          .select('id, original_input, actual_mins, status')
          .eq('user_id', userId)
          .eq('id', meetingId)
          .maybeSingle(),
      ]);
      setJobTasks((taskRows as { id: string; text: string; status: string }[]) || []);
      setSiblingMeetings((sibRows as Meeting[]) || []);
      const timeTask = timeRow as { original_input?: string | null; actual_mins?: number | null } | null;
      setJobTimeMins(
        timeTask &&
          isJobTimeTask(timeTask.original_input, meetingId) &&
          typeof timeTask.actual_mins === 'number' &&
          timeTask.actual_mins > 0
          ? timeTask.actual_mins
          : null
      );
    } else {
      setLinkedJob(null);
      setJobName(null);
      setJobTasks([]);
      setSiblingMeetings([]);
      setJobTimeMins(null);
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
        setEditingCommitment(false);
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
        await transitionReview.reviewBeforeCommit(undefined, {
          targetId: meeting.id, startAt: revision.startTime,
          durationMins: revision.durationMins, place: revision.locationText, title: revision.text,
        }, persist, '/api/transitions/preview-transfer', { sourceAt: meeting.start_time });
      } else {
        await transitionReview.reviewBeforeCommit(undefined, {
          operation: 'create', proposalId: meeting.id, kind: 'meeting',
          title: revision.text || meeting.text, startAt: revision.startTime,
          durationMins: revision.durationMins, place: revision.locationText,
        }, persist);
      }
      return;
    }
    await persist();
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

  async function saveNotes() {
    if (!meeting || notes.trim() === (meeting.notes || '')) return;
    if (!meeting.updated_at) {
      setError('Reload this commitment before saving notes.');
      return;
    }
    try {
      const result = await authedPatch(`/api/meetings/${meeting.id}`, {
        expectedUpdatedAt: meeting.updated_at,
        notes: notes.trim() || null,
      });
      if (!result.meeting || !result.verified) throw new Error(result.error || "Couldn't verify notes");
      setMeeting(result.meeting as Meeting);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save notes");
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

  function openContactEditor() {
    setContactDraft({
      name: contact?.name ?? '',
      phone: contact?.phone ?? '',
      email: contact?.email ?? '',
    });
    setContactEditing(true);
  }

  async function saveContact() {
    if (!meeting || contactSaving) return;
    const name = cleanContactName(contactDraft.name);
    if (!name) return;
    setContactSaving(true);
    setError(null);
    try {
      const result = await authedFetch(`/api/meetings/${meeting.id}/contact`, {
        name,
        phone: contactDraft.phone,
        email: contactDraft.email,
      });
      if (!result.contact?.id || !result.verified) {
        throw new Error(result.error || 'The client could not be verified.');
      }
      setContact(result.contact as Contact);
      setMeeting((prev) => (prev ? { ...prev, contact_id: result.contact.id } : prev));
      setContactEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the client");
    } finally {
      setContactSaving(false);
    }
  }

  async function saveJobTime(minutes: number) {
    if (!meeting || jobTimeSaving) return;
    setJobTimeSaving(true);
    setError(null);
    try {
      const result = await authedFetch(`/api/meetings/${meeting.id}/time`, { minutes });
      if (!result.task?.id || !result.verified) {
        throw new Error(result.error || 'The time could not be verified.');
      }
      setJobTimeMins(typeof result.minutes === 'number' ? result.minutes : minutes);
      setJobTimeEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the time");
    } finally {
      setJobTimeSaving(false);
    }
  }

  async function addRow(table: string, text: string, textKey = 'text') {
    if (!session || !text.trim()) return;
    const { error: e } = await supabase.from(table).insert({
      user_id: session.user.id,
      meeting_id: meetingId,
      [textKey]: text.trim(),
    });
    if (e) {
      console.error(e);
      setError("Couldn't save that — try again");
      return;
    }
    setError(null);
    await load();
  }

  async function addParticipant() {
    if (!session) return;
    const name = normalizePersonName(participantInput);
    if (!name) return;
    if (personAlreadyAdded(participants, name)) {
      setParticipantInput('');
      setAddingPerson(false);
      setError(null);
      return;
    }
    const { error: e } = await supabase.from('meeting_participants').insert({
      user_id: session.user.id,
      meeting_id: meetingId,
      name,
    });
    if (e) {
      console.error(e);
      setError("Couldn't add that person — try again");
      return;
    }
    setError(null);
    setParticipantInput('');
    setAddingPerson(false);
    await load();
  }

  async function addDecision() {
    if (!decisionInput.trim()) return;
    await addRow('meeting_decisions', decisionInput);
    setDecisionInput('');
    setAddingDecision(false);
  }

  async function addAction() {
    if (!actionInput.trim()) return;
    await addRow('meeting_actions', actionInput);
    setActionInput('');
    setAddingAction(false);
  }

  async function promoteAction(action: MeetingAction, date?: string) {
    if (action.task_id || promotingActionId) return;
    setPromotingActionId(action.id);
    setError(null);
    try {
      const result = await authedFetch(`/api/meetings/actions/${action.id}/promote`, date ? { date } : {});
      if (!result.task?.id || !result.verified) {
        throw new Error(result.error || 'The task promotion could not be verified.');
      }
      setPendingPromoteId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add this action to the task ledger.');
    } finally {
      setPromotingActionId(null);
    }
  }

  async function addObservation(draft: {
    text: string;
    media: CapturedMedia[];
    speaker?: CaptureSpeaker;
  }): Promise<boolean> {
    if (!session) return false;
    const attributed = formatObservationText(draft.text, draft.speaker ?? 'note');
    const prepared = buildObservationDraft(attributed || draft.text, draft.media);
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
    if (!meeting || !confirm('Delete this meeting and all its notes?')) return;
    setSaving(true);
    for (const m of media) {
      if (m.local_uri) void deleteMediaBlob(m.local_uri);
      if (m.storage_path) void deleteCloudMedia(m.storage_path);
    }
    const { error } = await supabase.from('meetings').delete().eq('id', meeting.id);
    setSaving(false);
    if (error) {
      console.error(error);
      setError("Couldn't delete the meeting");
      return;
    }
    router.push('/meetings');
  }

  if (loading || entLoading) {
    return (
      <div className="app-shell meeting-detail-surface">
        <div className="app-header ins-detail-instrument ins-detail-instrument--meeting meeting-detail-return">
          <UpLink href="/meetings" label="Meetings" />
        </div>
        <div className="content meeting-detail-content">
          <InstrumentLoadingState label="Loading meeting" variant="detail" />
        </div>
      </div>
    );
  }

  if (!canMeetings) {
    return <MeetingsPlanGate />;
  }

  if (!meeting) {
    return (
      <div className="app-shell">
        <div className="app-header ins-detail-instrument ins-detail-instrument--meeting">
          <UpLink href="/meetings" label="Meetings" />
          <div className="app-title">Meeting</div>
        </div>
        <div className="content">
          <p className="ins-detail-state ins-detail-state--error" role="alert">{error || 'Meeting not found'}</p>
          {error ? (
            <button type="button" className="btn-steel" onClick={() => void load()} disabled={saving}>
              Try again
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const mediaByObservation = groupMediaByObservation(media);

  return (
    <div className="app-shell meeting-detail-surface" data-meeting-id={meeting.id}>
      {isDesktop ? (
        <>
          <DesktopWorkspaceSlot region="navigator">
            <aside className="desk-meeting-navigator">
              <header className="desk-meeting-navigator__heading"><span>MEETING REGISTER</span><strong>Related conversations</strong></header>
              <nav className="desk-meeting-navigator__list" aria-label="Related meetings">
                {siblingMeetings.filter((item) => item.id !== meeting.id).slice(0, 12).map((item) => <Link key={item.id} href={`/meetings/${item.id}`} className="desk-meeting-navigator__item"><strong>{item.text || 'Untitled meeting'}</strong><small>{fmtMeetingWindow(item.start_time, item.duration_mins)}</small></Link>)}
                {siblingMeetings.filter((item) => item.id !== meeting.id).length === 0 ? <p className="desk-meeting-navigator__empty">No related conversations.</p> : null}
              </nav>
              <div className="desk-meeting-navigator__divider" />
              <nav className="desk-meeting-navigator__sections" aria-label="Meeting sections"><a href="#meeting-observations">Observations & media</a><button type="button" onClick={() => setDesktopInspectorTab("people")}>People</button><button type="button" onClick={() => setDesktopInspectorTab("outcomes")}>Decisions & actions</button><a href="#meeting-freeform-notes">Notes</a></nav>
            </aside>
          </DesktopWorkspaceSlot>
          <DesktopWorkspaceSlot region="inspector">
            <aside className="desk-meeting-inspector">
              <header className="desk-meeting-inspector__heading"><span>CONTEXTUAL INSPECTOR</span><strong>Meeting record</strong></header>
              <div className="desk-meeting-inspector__tabs" role="tablist" aria-label="Meeting inspector">
                {(['outcomes', 'people', 'context'] as const).map((tab) => <button key={tab} type="button" role="tab" aria-selected={desktopInspectorTab === tab} className={desktopInspectorTab === tab ? 'is-active' : ''} onClick={() => setDesktopInspectorTab(tab)}>{tab === 'outcomes' ? 'Outcomes' : tab === 'people' ? 'People' : 'Context'}</button>)}
              </div>
              {desktopInspectorTab === 'outcomes' ? <div className="desk-meeting-inspector__body">
                <div className="desk-meeting-inspector__metrics"><div><strong>{observations.length}</strong><span>Observations</span></div><div><strong>{decisions.length}</strong><span>Decisions</span></div><div><strong>{actions.length}</strong><span>Actions</span></div></div>
                <section id="meeting-decisions"><h2>Decisions recorded</h2>{decisions.length ? decisions.slice(0, 5).map((item) => <p key={item.id}>{item.text}</p>) : <small>No decisions recorded.</small>}</section>
                <section id="meeting-actions"><h2>Follow-through</h2>{actions.length ? actions.slice(0, 8).map((item) => <div key={item.id} className="desk-meeting-inspector__action"><span>{item.text}</span><small>{item.task_id ? 'In task ledger' : 'Not yet placed'}</small></div>) : <small>No actions recorded.</small>}</section>
              </div> : null}
              {desktopInspectorTab === 'people' ? <div className="desk-meeting-inspector__body"><section id="meeting-attendees"><h2>Attendees <span>{participants.length}</span></h2>{participants.length ? participants.map((person) => <p key={person.id}>{person.name}</p>) : <small>No attendees listed.</small>}</section></div> : null}
              {desktopInspectorTab === 'context' ? <div className="desk-meeting-inspector__body">
                <section><h2>Linked Job</h2>{linkedJob ? <Link href={`/jobs/${linkedJob.id}`}>{linkedJob.name}</Link> : <small>No Job linked</small>}</section>
                <section><h2>Location</h2><p>{meeting.location_text || 'No location recorded'}</p></section>
                <section><h2>Commitment</h2><p>{fmtMeetingWindow(meeting.start_time, meeting.duration_mins)}</p><button type="button" className="meeting-pill meeting-pill--primary" onClick={() => setEditingCommitment(true)}>Edit commitment</button></section>
              </div> : null}
            </aside>
          </DesktopWorkspaceSlot>
        </>
      ) : null}

      <div className="app-header meeting-detail-header ins-detail-instrument ins-detail-instrument--meeting meeting-detail-return">
        <UpLink href="/meetings" label="Meetings" />
        <h1 className="app-title meeting-detail-title">{meeting.text || 'Meeting'}</h1>
      </div>

      <MeetingNextStep
        kind={meeting.kind}
        status={meeting.status}
        startTime={meeting.start_time}
        durationMins={meeting.duration_mins}
        markingDone={markingDone}
        onMarkDone={() => void markDone()}
      />

      <div id="meeting-brief" className="meeting-brief">
        <MeetingRecordHero
          shape={commitmentShape(meeting.kind)}
          windowLabel={fmtMeetingWindow(meeting.start_time, meeting.duration_mins)}
          locationText={meeting.location_text}
          joinUrl={meeting.join_url ?? null}
          joinLink={meeting.join_link ?? null}
          briefDelivery={meeting.brief_delivery ?? null}
          clashRead={clashRead}
          jobName={jobName}
          jobHref={jobName && meeting.job_id ? `/jobs/${meeting.job_id}` : null}
          kind={meeting.kind ?? 'meeting'}
          status={meeting.status ?? 'scheduled'}
          attendeeCount={participants.length}
          observationCount={observations.length}
          decisionCount={decisions.length}
          actionCount={actions.length}
          openActionCount={actions.filter((action) => !action.task_id).length}
          onEdit={() => setEditingCommitment(true)}
        />
        <MeetingTripPill
          userId={session.user.id}
          meetingStartIso={meeting.start_time}
        />
      </div>

      <div className="content meeting-detail-content ins-detail-content">
        {error && (
          <p className="meeting-capture-error" role="alert">
            {error}
          </p>
        )}

        <section className="meeting-record-card ins-detail-section" aria-label="Client">
          <header className="meeting-record-card__head">
            <div className="meeting-record-card__heading">
              <span className="meeting-record-card__kicker">Contact</span>
              <h2 className="meeting-record-card__title">Client</h2>
            </div>
            {contactEditing ? null : (
              <button type="button" className="meeting-record-action" onClick={openContactEditor}>
                {contact ? 'Change' : 'Add client'}
              </button>
            )}
          </header>
          {contactEditing ? (
            <form
              className="meeting-client"
              onSubmit={(e) => {
                e.preventDefault();
                void saveContact();
              }}
            >
              <label htmlFor="meeting-client-name">Name</label>
              <input
                id="meeting-client-name"
                type="text"
                autoComplete="name"
                value={contactDraft.name}
                onChange={(e) => setContactDraft((d) => ({ ...d, name: e.target.value }))}
              />
              <label htmlFor="meeting-client-phone">Phone</label>
              <input
                id="meeting-client-phone"
                type="tel"
                autoComplete="tel"
                value={contactDraft.phone}
                onChange={(e) => setContactDraft((d) => ({ ...d, phone: e.target.value }))}
              />
              <label htmlFor="meeting-client-email">Email</label>
              <input
                id="meeting-client-email"
                type="email"
                autoComplete="email"
                value={contactDraft.email}
                onChange={(e) => setContactDraft((d) => ({ ...d, email: e.target.value }))}
              />
              <div className="meeting-client__actions">
                <button
                  type="submit"
                  className="meeting-record-action meeting-record-action--solid"
                  disabled={contactSaving || !cleanContactName(contactDraft.name)}
                >
                  {contactSaving ? 'Saving…' : 'Save client'}
                </button>
                <button
                  type="button"
                  className="meeting-record-action"
                  onClick={() => setContactEditing(false)}
                  disabled={contactSaving}
                >
                  Cancel
                </button>
              </div>
              <small>One row per client. The name finds the same client next time.</small>
            </form>
          ) : contact ? (
            <p className="meeting-client__read">
              <strong>{contact.name}</strong>
              {contact.phone ? <a href={telHref(contact.phone)}>{contact.phone}</a> : null}
              {contact.email ? <a href={mailtoHref(contact.email)}>{contact.email}</a> : null}
            </p>
          ) : (
            <p className="meeting-record-empty">
              No client added. Add a name, phone and email once, and every meeting with this
              client can use it.
            </p>
          )}
        </section>

        <div className="meeting-record-capture">
        <MeetingCaptureDock
          meetingId={meetingId}
          saving={saving}
          recording={cap.recording}
          captureError={cap.captureError}
          draftText={draft.state.text}
          draftMedia={draft.state.media}
          onTextChange={draft.setText}
          onAddPhoto={addObservationPhoto}
          onToggleVoice={() => void toggleObservationVoice()}
          onRemoveMedia={removeDraftMedia}
          observationOpen={capturingObservation}
          onBeginObservation={startObservation}
          onSubmitObservation={saveObservation}
          onSubmitDecision={async (text) => {
            await addRow('meeting_decisions', text);
            setDecisionInput('');
            setAddingDecision(false);
          }}
          onSubmitAction={async (text) => {
            await addRow('meeting_actions', text);
            setActionInput('');
            setAddingAction(false);
          }}
          onSubmitAttendee={async (name) => {
            if (!session) return;
            const n = normalizePersonName(name);
            if (!n) return;
            if (personAlreadyAdded(participants, n)) return;
            const { error: e } = await supabase.from('meeting_participants').insert({
              user_id: session.user.id,
              meeting_id: meetingId,
              name: n,
            });
            if (e) {
              console.error(e);
              setError("Couldn't add that person — try again");
              return;
            }
            setParticipantInput('');
            setAddingPerson(false);
            await load();
          }}
        />
        </div>

        {linkedJob && meetingHasEnded(meeting) ? (
          <section className="meeting-record-card ins-detail-section" aria-label="Time on the job">
            <header className="meeting-record-card__head">
              <div className="meeting-record-card__heading">
                <span className="meeting-record-card__kicker">Job time</span>
                <h2 className="meeting-record-card__title">Time on the job</h2>
              </div>
              {jobTimeEditing ? null : (
                <button
                  type="button"
                  className="meeting-record-action"
                  onClick={() => {
                    setJobTimeDraft(String(jobTimeMins ?? meeting.duration_mins ?? ''));
                    setJobTimeEditing(true);
                  }}
                >
                  {jobTimeMins == null ? 'Add time' : 'Change'}
                </button>
              )}
            </header>
            {jobTimeEditing ? (
              <form
                className="meeting-job-time"
                onSubmit={(e) => {
                  e.preventDefault();
                  const answered = cleanJobTimeMins(jobTimeDraft);
                  if (answered != null) void saveJobTime(answered);
                }}
              >
                <label htmlFor="meeting-job-time-input">Minutes on the job</label>
                <input
                  id="meeting-job-time-input"
                  type="number"
                  min={1}
                  max={1440}
                  step={1}
                  inputMode="numeric"
                  value={jobTimeDraft}
                  onChange={(e) => setJobTimeDraft(e.target.value)}
                />
                <button
                  type="submit"
                  className="meeting-record-action meeting-record-action--solid"
                  disabled={jobTimeSaving || cleanJobTimeMins(jobTimeDraft) == null}
                >
                  {jobTimeSaving ? 'Saving…' : 'Save time'}
                </button>
                <button
                  type="button"
                  className="meeting-record-action"
                  onClick={() => setJobTimeEditing(false)}
                  disabled={jobTimeSaving}
                >
                  Cancel
                </button>
                {typeof meeting.duration_mins === 'number' && meeting.duration_mins > 0 ? (
                  <small>
                    Booked for {formatJobTimeMins(meeting.duration_mins)}. Change it to the real
                    time.
                  </small>
                ) : null}
              </form>
            ) : (
              <p className="meeting-record-empty">
                {jobTimeMins == null
                  ? 'Time not added. It goes on the Job only when you answer.'
                  : `${formatJobTimeMins(jobTimeMins)} on the linked Job.`}
              </p>
            )}
          </section>
        ) : null}

        <section id={!isDesktop ? "meeting-attendees" : undefined} className="meeting-record-card ins-detail-section" aria-label="Attendees">
          <header className="meeting-record-card__head">
            <div className="meeting-record-card__heading">
              <span className="meeting-record-card__kicker">People</span>
              <h2 className="meeting-record-card__title">
                In the room <span className="meeting-record-card__count">{participants.length}</span>
              </h2>
            </div>
            <button
              type="button"
              className="meeting-record-action"
              onClick={() => setAddingPerson((v) => !v)}
              disabled={saving}
            >
              {addingPerson ? 'Cancel' : '+ Person'}
            </button>
          </header>
          {addingPerson ? (
            <MeetingInlineComposer
              id="meeting-attendee-input"
              label="Add a person"
              placeholder="Name"
              value={participantInput}
              submitLabel="Add person"
              disabled={saving}
              onChange={setParticipantInput}
              onSubmit={() => void addParticipant()}
            />
          ) : null}
          {participants.length === 0 && !addingPerson ? (
            <p className="meeting-record-empty">
              No one listed yet. Add the people in the room so decisions and
              actions have an owner.
            </p>
          ) : null}
          {participants.length ? (
            <ul className="meeting-chip-list" aria-label="Meeting attendees">
              {participants.map((p) => (
                <li key={p.id} className="meeting-chip">
                  <span>{p.name}</span>
                  <button
                    type="button"
                    className="meeting-chip__remove"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => void removeRow('meeting_participants', p.id)}
                  >
                    <TrashIcon size={13} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <MeetingObservations
          id="meeting-observations"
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
          onRemoveDraftMedia={removeDraftMedia}
          onCancelObservation={cancelObservation}
          photoInputRef={cap.photoRef}
          onPhotoInputChange={cap.onPhotoInputChange}
        />

        <section id={!isDesktop ? "meeting-decisions" : undefined} className="meeting-record-card ins-detail-section" aria-label="Decisions">
          <header className="meeting-record-card__head">
            <div className="meeting-record-card__heading">
              <span className="meeting-record-card__kicker">Agreed</span>
              <h2 className="meeting-record-card__title">
                Decisions <span className="meeting-record-card__count">{decisions.length}</span>
              </h2>
            </div>
            <button
              type="button"
              className="meeting-record-action"
              onClick={() => setAddingDecision((v) => !v)}
              disabled={saving}
            >
              {addingDecision ? 'Cancel' : '+ Decision'}
            </button>
          </header>
          {addingDecision ? (
            <MeetingInlineComposer
              id="meeting-decision-input"
              label="Record a decision"
              placeholder="What was agreed?"
              value={decisionInput}
              submitLabel="Add decision"
              disabled={saving}
              onChange={setDecisionInput}
              onSubmit={() => void addDecision()}
            />
          ) : null}
          {decisions.length === 0 && !addingDecision ? (
            <p className="meeting-record-empty">
              No decisions recorded. Write down what was agreed while it is
              still fresh.
            </p>
          ) : null}
          {decisions.length ? (
            <ol className="meeting-ledger" aria-label="Decisions recorded">
              {decisions.map((d, index) => (
                <li key={d.id} className="meeting-ledger__row">
                  <span className="meeting-ledger__index">{String(index + 1).padStart(2, '0')}</span>
                  <span className="meeting-ledger__text">{d.text}</span>
                  <button
                    type="button"
                    className="meeting-chip__remove"
                    aria-label="Remove decision"
                    onClick={() => void removeRow('meeting_decisions', d.id)}
                  >
                    <TrashIcon size={13} />
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
        </section>

        <section id={!isDesktop ? "meeting-actions" : undefined} className="meeting-record-card ins-detail-section" aria-label="Actions">
          <header className="meeting-record-card__head">
            <div className="meeting-record-card__heading">
              <span className="meeting-record-card__kicker">Follow-through</span>
              <h2 className="meeting-record-card__title">
                Actions <span className="meeting-record-card__count">{actions.length}</span>
              </h2>
            </div>
            <button
              type="button"
              className="meeting-record-action"
              onClick={() => setAddingAction((v) => !v)}
              disabled={saving}
            >
              {addingAction ? 'Cancel' : '+ Action'}
            </button>
          </header>
          {addingAction ? (
            <MeetingInlineComposer
              id="meeting-action-input"
              label="Record an action"
              placeholder="What needs to happen next?"
              value={actionInput}
              submitLabel="Add action"
              disabled={saving}
              onChange={setActionInput}
              onSubmit={() => void addAction()}
            />
          ) : null}
          {actions.length === 0 && !addingAction ? (
            <p className="meeting-record-empty">
              No actions yet. Each action is a loop; place it in the task ledger
              so it appears on your day.
            </p>
          ) : null}
          {actions.length ? (
            <ul className="meeting-action-list" aria-label="Meeting actions">
              {actions.map((a) => (
                <li key={a.id} className="meeting-action-row" data-placement={a.task_id ? 'ledger' : 'open'}>
                  <span className="meeting-action-row__mark" aria-hidden="true" />
                  <div className="meeting-action-row__main">
                    <span className="meeting-action-row__text">{a.text}</span>
                    <small className="meeting-action-row__state">
                      {a.task_id ? 'In the task ledger' : 'Open loop — not yet in the task ledger'}
                    </small>
                  </div>
                  {a.task_id ? (
                    <span className="meeting-source-tag" aria-label="Added to task ledger">Placed</span>
                  ) : pendingPromoteId === a.id ? (
                    <span className="meeting-promote-date">
                      <input
                        type="date"
                        value={pendingPromoteDate}
                        onChange={(e) => setPendingPromoteDate(e.target.value)}
                        aria-label="Task date"
                      />
                      <button
                        type="button"
                        className="meeting-record-action meeting-record-action--solid"
                        disabled={Boolean(promotingActionId)}
                        onClick={() => {
                          const chosen = pendingPromoteDate;
                          setPendingPromoteId(null);
                          void promoteAction(a, chosen || undefined);
                        }}
                      >
                        {promotingActionId === a.id ? 'Adding…' : 'Add'}
                      </button>
                      <button
                        type="button"
                        className="meeting-record-action"
                        disabled={Boolean(promotingActionId)}
                        onClick={() => setPendingPromoteId(null)}
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="meeting-record-action meeting-record-action--solid"
                      disabled={Boolean(promotingActionId)}
                      onClick={() => {
                        setPendingPromoteId(a.id);
                        const now = new Date();
                        setPendingPromoteDate(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0'));

                      }}
                    >
                      Add to tasks
                    </button>
                  )}
                  <button
                    type="button"
                    className="meeting-chip__remove"
                    aria-label="Remove action"
                    onClick={() => void removeRow('meeting_actions', a.id)}
                    disabled={Boolean(a.task_id)}
                    title={a.task_id ? 'Remove the task link from the task ledger before removing this action.' : undefined}
                  >
                    <TrashIcon size={13} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <MeetingConnections
          meeting={meeting}
          job={linkedJob}
          allJobs={allJobs}
          jobTasks={jobTasks}
          siblingMeetings={siblingMeetings}
          linking={linkingJob}
          onLinkJob={linkJob}
        />

        <section id="meeting-freeform-notes" className="meeting-record-card ins-detail-section ins-detail-section--notes" aria-label="Meeting notes">
          <header className="meeting-record-card__head">
            <div className="meeting-record-card__heading">
              <span className="meeting-record-card__kicker">Free text</span>
              <h2 className="meeting-record-card__title">Notes</h2>
            </div>
          </header>
          <PillReveal label="Notes">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => void saveNotes()}
            placeholder="Free-form notes for this meeting"
            rows={4}
            style={{ width: '100%', boxSizing: 'border-box' }}
          />
          </PillReveal>
        </section>

        {linkedJob && session?.user?.id && (
          <JobFilesPanel
            jobId={linkedJob.id}
            userId={session.user.id}
            variant="meeting"
          />
        )}

        {session?.user?.id && (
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
        )}

        <button
          type="button"
          className="btn-text"
          style={{ color: 'var(--hazard)', marginTop: 16 }}
          onClick={() => void deleteMeeting()}
          disabled={saving}
        >
          Delete meeting
        </button>
        {transitionReview.dialog}
        {editingCommitment ? (
          <MeetingEditSheet
            meeting={meeting}
            jobs={allJobs}
            saving={revisionSaving}
            onClose={() => setEditingCommitment(false)}
            onSave={saveCommitmentRevision}
          />
        ) : null}
      </div>
    </div>
  );
}
