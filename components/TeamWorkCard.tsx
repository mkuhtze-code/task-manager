'use client';

import { useCallback, useEffect, useState } from 'react';
import { authedGet, authedSend } from '@/lib/authedFetch';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { SkeletonSwap } from '@/lib/ui/motion';
import type { TeamMemberDetail } from '@/lib/teams/readModel';
import type {
  AssignableWork,
  WorkAssignmentView,
  WorkKind,
  WorkProgress,
} from '@/lib/teams/workAssignments';

type WorkResponse = {
  incoming?: WorkAssignmentView[];
  sent?: WorkAssignmentView[];
  assignable?: AssignableWork;
  error?: string;
};
type AssignmentResponse = {
  assignment?: WorkAssignmentView;
  error?: string;
};

function nameText(person: {
  displayName: string | null;
  email: string | null;
}): string {
  return person.displayName || person.email || 'Teammate';
}

function personName(
  view: WorkAssignmentView,
  side: 'from' | 'to'
): string {
  const name = side === 'from' ? view.createdByName : view.targetName;
  return name || 'a teammate';
}

function progressText(progress: WorkProgress | null): string {
  if (!progress || progress.total === 0) return 'No tasks added yet';
  return `${progress.done} of ${progress.total} tasks done`;
}

function detailText(work: WorkAssignmentView): string {
  if (work.kind === 'job') {
    return progressText(work.progress);
  }
  if (!work.startsAt) return 'No time set';
  const date = new Date(work.startsAt);
  if (Number.isNaN(date.getTime())) return 'Start time not set';
  return `Starts ${date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} at ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

/**
 * Assigned work on the team screen: a manager gives one of their jobs or
 * meetings to a teammate. The copy appears in the teammate's own workspace.
 */
export default function TeamWorkCard({
  teamId,
  viewerId,
  canManage,
  members,
}: {
  teamId: string;
  viewerId: string | null;
  canManage: boolean;
  members: TeamMemberDetail[];
}) {
  const [incoming, setIncoming] = useState<WorkAssignmentView[]>([]);
  const [sent, setSent] = useState<WorkAssignmentView[]>([]);
  const [assignable, setAssignable] = useState<AssignableWork>({
    jobs: [],
    meetings: [],
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [kind, setKind] = useState<WorkKind>('job');
  const [target, setTarget] = useState('');
  const [itemId, setItemId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await authedGet<WorkResponse>(`/api/teams/${teamId}/work`);
      if (!res.ok) {
        setError(res.data.error || 'Could not load the team work.');
        return;
      }
      setIncoming(res.data.incoming ?? []);
      setSent(res.data.sent ?? []);
      setAssignable(
        res.data.assignable ?? { jobs: [], meetings: [] }
      );
    } catch {
      setError('Could not load the team work.');
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load]);

  const teammates = members.filter(
    (member) => !member.isViewer && member.userId !== viewerId
  );
  const options: { id: string; label: string; detail: string | null }[] =
    kind === 'job'
      ? assignable.jobs.map((job) => ({
          id: job.id,
          label: job.name,
          detail: job.detail,
        }))
      : assignable.meetings.map((meeting) => ({
          id: meeting.id,
          label: meeting.text,
          detail: meeting.detail,
        }));

  async function give(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (formBusy || !target || !itemId) return;
    setFormBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<AssignmentResponse>(
        `/api/teams/${teamId}/work`,
        'POST',
        { kind, targetUserId: target, itemId }
      );
      if (!res.ok || !res.data.assignment) {
        setError(res.data.error || 'Could not give this work.');
        return;
      }
      const given = res.data.assignment;
      setItemId('');
      setNotice(
        `Gave ${given.kind === 'job' ? 'a job' : 'a meeting'} to ${
          given.targetName || 'your teammate'
        }.`
      );
      await load();
    } catch {
      setError('Could not give this work.');
    } finally {
      setFormBusy(false);
    }
  }

  async function cancel(work: WorkAssignmentView) {
    setBusyId(work.id);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<AssignmentResponse>(
        `/api/teams/${teamId}/work/${work.id}`,
        'DELETE'
      );
      if (!res.ok) {
        setError(res.data.error || 'Could not cancel this work.');
        return;
      }
      setNotice('Work cancelled.');
      await load();
    } catch {
      setError('Could not cancel this work.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="account-card team-card">
      <h2 className="account-card-heading">Assigned work</h2>

      {notice ? (
        <p className="team-notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="team-error" role="alert">
          {error}
        </p>
      ) : null}

      {canManage && teammates.length > 0 ? (
        <form className="team-invite-form team-offer-form" onSubmit={give}>
          <label className="team-field team-field--role">
            <span>Kind</span>
            <select
              className="team-input"
              value={kind}
              disabled={formBusy}
              onChange={(event) => {
                setKind(event.target.value === 'meeting' ? 'meeting' : 'job');
                setItemId('');
              }}
            >
              <option value="job">Job</option>
              <option value="meeting">Meeting</option>
            </select>
          </label>
          <label className="team-field team-field--role">
            <span>Teammate</span>
            <select
              className="team-input"
              value={target}
              required
              disabled={formBusy}
              onChange={(event) => setTarget(event.target.value)}
            >
              <option value="">Choose</option>
              {teammates.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {nameText(member)}
                </option>
              ))}
            </select>
          </label>
          <label className="team-field">
            <span>{kind === 'job' ? 'Job' : 'Meeting'}</span>
            <select
              className="team-input"
              value={itemId}
              required
              disabled={formBusy || options.length === 0}
              onChange={(event) => setItemId(event.target.value)}
            >
              <option value="">
                {options.length === 0
                  ? `No ${kind === 'job' ? 'jobs' : 'meetings'} yet`
                  : 'Choose'}
              </option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.detail
                    ? `${option.label} · ${option.detail}`
                    : option.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="btn btn-steel team-invite-submit"
            disabled={formBusy || !target || !itemId}
          >
            {formBusy ? 'Giving…' : 'Give work'}
          </button>
        </form>
      ) : null}

      <SkeletonSwap loading={loading} label="Loading team work" skeleton={<InstrumentLoadingState label="Loading team work" variant="panel" rows={3} />}>
        <>
          <h3 className="team-offer-heading">For you</h3>
          {incoming.length === 0 ? (
            <p className="team-empty">No work given to you.</p>
          ) : (
            <ul className="team-member-list">
              {incoming.map((work) => (
                <li key={work.id} className="team-member">
                  <div className="team-member-main">
                    <strong className="team-member-name">
                      {work.kind === 'job' ? 'Job' : 'Meeting'}: {work.title}
                    </strong>
                    <span className="team-member-email">
                      From {personName(work, 'from')} · {detailText(work)}
                    </span>
                  </div>
                  <div className="team-member-side">
                    <span className="team-member-role">
                      {work.statusLabel}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3 className="team-offer-heading">You gave</h3>
          {sent.length === 0 ? (
            <p className="team-empty">You have not given work yet.</p>
          ) : (
            <ul className="team-member-list">
              {sent.map((work) => (
                <li key={work.id} className="team-member">
                  <div className="team-member-main">
                    <strong className="team-member-name">
                      {work.kind === 'job' ? 'Job' : 'Meeting'}: {work.title}
                    </strong>
                    <span className="team-member-email">
                      To {personName(work, 'to')} · {detailText(work)}
                    </span>
                  </div>
                  <div className="team-member-side">
                    <span className="team-member-role">
                      {work.statusLabel}
                    </span>
                    {work.status === 'open' ? (
                      <div className="team-member-actions">
                        <button
                          type="button"
                          className="team-action team-action-danger"
                          disabled={busyId !== null}
                          onClick={() => cancel(work)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      </SkeletonSwap>
    </section>
  );
}
