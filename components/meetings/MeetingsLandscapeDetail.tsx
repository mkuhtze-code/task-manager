'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import type {
  Meeting,
  MeetingParticipant,
  MeetingObservation,
  MeetingDecision,
  MeetingAction,
} from '@/lib/meetingTypes';
import type { Job } from '@/lib/jobTypes';
import { fmtMeetingWindow } from '@/lib/meetingUtils';
import { localDateStr } from '@/lib/timeFormat';
import { useNow } from '@/hooks/useNow';
import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';
import { authedPatch } from '@/lib/authedFetch';
import { buildCommitmentPlan, type CommitmentAction } from '@/lib/meetings/commitmentDetail';
import { readCommitmentDetails } from '@/lib/meetings/commitmentDetails';
import MeetingRecordHero from '@/components/meetings/MeetingRecordHero';
import MeetingEditSheet, { type MeetingRevision } from '@/components/meetings/MeetingEditSheet';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';

/**
 * Right-hand meeting pane for phone landscape. It reuses the same record hero,
 * edit sheet and commit endpoints as the full meeting page, in a compact
 * scrollable column so the list stays visible on the left.
 */
export default function MeetingsLandscapeDetail({
  meeting,
  jobs,
  onUpdated,
}: {
  meeting: Meeting;
  jobs: Job[];
  onUpdated: (meeting: Meeting) => void;
}) {
  const router = useRouter();
  const now = useNow(30_000);
  const transitionReview = useTransitionImpactReview();
  const [participants, setParticipants] = useState<MeetingParticipant[]>([]);
  const [observations, setObservations] = useState<MeetingObservation[]>([]);
  const [decisions, setDecisions] = useState<MeetingDecision[]>([]);
  const [actions, setActions] = useState<MeetingAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [markingDone, setMarkingDone] = useState(false);

  const loadRelated = useCallback(async () => {
    setLoading(true);
    const run = async (table: string) => {
      const { data } = await supabase
        .from(table)
        .select('*')
        .eq('meeting_id', meeting.id)
        .order('created_at', { ascending: false });
      return (data as unknown[]) || [];
    };
    const [people, obs, dec, act] = await Promise.all([
      run('meeting_participants'),
      run('meeting_observations'),
      run('meeting_decisions'),
      run('meeting_actions'),
    ]);
    setParticipants(people as MeetingParticipant[]);
    setObservations(obs as MeetingObservation[]);
    setDecisions(dec as MeetingDecision[]);
    setActions(act as MeetingAction[]);
    setLoading(false);
  }, [meeting.id]);

  useEffect(() => {
    void loadRelated();
  }, [loadRelated]);

  const details = useMemo(() => readCommitmentDetails(meeting.details), [meeting.details]);
  const jobName = meeting.job_id ? jobs.find((job) => job.id === meeting.job_id)?.name ?? null : null;
  const plan = useMemo(
    () => buildCommitmentPlan({
      kind: meeting.kind ?? 'meeting',
      status: meeting.status ?? 'scheduled',
      startTime: meeting.start_time ?? null,
      plannedDate: meeting.planned_date ?? null,
      durationMins: meeting.duration_mins ?? 30,
      now,
      details,
      locationText: meeting.location_text ?? null,
      lat: meeting.lat ?? null,
      lng: meeting.lng ?? null,
      participantCount: participants.length,
    }),
    [meeting, details, participants.length, now],
  );
  const windowLabel = fmtMeetingWindow(meeting.start_time, meeting.duration_mins)
    || (meeting.planned_date ? localDateStr(new Date(`${meeting.planned_date}T12:00:00`)) : 'No time set');

  async function markDone() {
    if (!meeting.updated_at || markingDone) return;
    setMarkingDone(true);
    setError(null);
    try {
      const result = await authedPatch(`/api/meetings/${meeting.id}`, {
        expectedUpdatedAt: meeting.updated_at,
        status: 'completed',
      });
      if (!result.meeting || !result.verified) throw new Error(result.error || 'The done change could not be verified.');
      onUpdated(result.meeting as Meeting);
      await loadRelated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't mark this commitment done");
    } finally {
      setMarkingDone(false);
    }
  }

  async function saveRevision(revision: MeetingRevision) {
    if (!meeting.updated_at || saving) return;
    const persist = async () => {
      setSaving(true);
      setError(null);
      try {
        const result = await authedPatch(`/api/meetings/${meeting.id}`, {
          expectedUpdatedAt: meeting.updated_at,
          ...revision,
        });
        if (!result.meeting || !result.verified) throw new Error(result.error || 'The commitment save could not be verified.');
        onUpdated(result.meeting as Meeting);
        setEditing(false);
        await loadRelated();
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't revise this commitment");
        return false;
      } finally {
        setSaving(false);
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

  function handleAction(action: CommitmentAction) {
    if (action.kind === 'edit') {
      setEditing(true);
      return;
    }
    if (action.kind === 'done') {
      void markDone();
      return;
    }
    if (action.kind === 'link') {
      window.open(action.href, '_blank', 'noopener,noreferrer');
      return;
    }
    if (action.kind === 'copy') {
      void navigator.clipboard?.writeText(action.value).catch(() => {});
      return;
    }
    // Capture and people panels open the full record, where the observation
    // and participant editors live.
    router.push(`/meetings/${meeting.id}`);
  }

  const primaryAction = plan.nextStep.primary;
  const secondaryAction = plan.nextStep.secondary;
  const quickActions: CommitmentAction[] = [primaryAction, secondaryAction]
    .filter((item): item is CommitmentAction => Boolean(item));

  return (
    <aside className="meetings-landscape-detail" aria-label="Selected meeting details" data-testid="meetings-landscape-detail">
      <div className="meetings-landscape-detail__scroll">
        {loading ? (
          <div className="meetings-landscape-detail__loading"><InstrumentLoadingState label="Loading meeting" /></div>
        ) : (
          <>
            {error ? <p className="commitment-error commitment-page-error" role="alert">{error}</p> : null}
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
              onEdit={() => setEditing(true)}
            />
            <div className="meetings-landscape-detail__quick" role="group" aria-label="Quick actions">
              <Link href={`/meetings/${meeting.id}`} className="commitment-btn commitment-btn--quiet">Open full record</Link>
              <button type="button" className="commitment-btn commitment-btn--quiet" onClick={() => setEditing(true)}>Edit</button>
              {meeting.status !== 'completed' ? (
                <button type="button" className="commitment-btn commitment-btn--primary" disabled={markingDone} onClick={() => void markDone()}>
                  {markingDone ? 'Marking done…' : 'Mark done'}
                </button>
              ) : null}
            </div>
            {details.brief ? (
              <section className="meetings-landscape-section">
                <h2>Brief</h2>
                <p>{details.brief}</p>
              </section>
            ) : null}
            {meeting.notes ? (
              <section className="meetings-landscape-section">
                <h2>Notes</h2>
                <p className="meetings-landscape-section__pre">{meeting.notes}</p>
              </section>
            ) : null}
            {participants.length ? (
              <section className="meetings-landscape-section">
                <h2>People</h2>
                <p>{participants.map((person) => person.name).join(', ')}</p>
              </section>
            ) : null}
            {observations.length ? (
              <section className="meetings-landscape-section">
                <h2>Observations</h2>
                <ul>
                  {observations.slice(0, 6).map((item) => <li key={item.id}>{item.text}</li>)}
                </ul>
              </section>
            ) : null}
            {decisions.length ? (
              <section className="meetings-landscape-section">
                <h2>Decisions</h2>
                <ul>
                  {decisions.map((item) => <li key={item.id}>{item.text}</li>)}
                </ul>
              </section>
            ) : null}
            {actions.length ? (
              <section className="meetings-landscape-section">
                <h2>Actions</h2>
                <ul>
                  {actions.map((item) => <li key={item.id}>{item.text}{item.task_id ? ' · In tasks' : ' · Open'}</li>)}
                </ul>
              </section>
            ) : null}
            {!details.brief && !meeting.notes && !observations.length && !decisions.length && !actions.length && quickActions.length === 0 ? (
              <p className="meetings-landscape-section meetings-landscape-section--empty">Nothing captured yet. Open the full record to add notes.</p>
            ) : null}
          </>
        )}
      </div>
      {editing ? (
        <MeetingEditSheet
          meeting={meeting}
          jobs={jobs}
          saving={saving}
          onClose={() => { if (!saving) setEditing(false); }}
          onSave={saveRevision}
        />
      ) : null}
      {transitionReview.dialog}
    </aside>
  );
}
