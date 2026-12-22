'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import { authedGet, authedSend } from '@/lib/authedFetch';
import type { ActiveTeam, TeamDetail } from '@/lib/teams/readModel';
import { useTeamsNav } from '@/components/teams/TeamNavProvider';
import './team-actions.css';

export type TeamActionKind = 'task' | 'job' | 'meeting';

export type TeamActionItem = {
  kind: TeamActionKind;
  /** The source row id. Needed for a job or meeting. */
  id?: string;
  title: string;
  notes?: string | null;
  estimateMins?: number | null;
};

export function teamActionLabel(kind: TeamActionKind): string {
  if (kind === 'task') return 'Send task to a teammate';
  if (kind === 'job') return 'Give job to a teammate';
  return 'Give meeting to a teammate';
}

function actionVerb(kind: TeamActionKind): string {
  if (kind === 'task') return 'Send task';
  if (kind === 'job') return 'Give job';
  return 'Give meeting';
}

type TeamDetailResponse = { team?: TeamDetail; error?: string };

function plainError(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|\{|\}|<html/i.test(text)) return fallback;
  return text;
}

/**
 * The team actions sheet: pick a managed team, pick a teammate, then send a
 * task offer or give a job/meeting. It uses the existing team work and task
 * offer APIs. Only an owner or admin can open it.
 */
export default function TeamActionSheet({
  item,
  onClose,
  onSent,
}: {
  item: TeamActionItem;
  onClose: () => void;
  onSent?: (message: string) => void;
}) {
  const { managedTeams } = useTeamsNav();
  const dialogRef = useDialogA11y<HTMLElement>(onClose);
  const [teamId, setTeamId] = useState<string>(managedTeams[0]?.teamId ?? '');
  const [members, setMembers] = useState<TeamDetail['members']>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const openedAtRef = useRef(Date.now());

  useEffect(() => {
    if (!teamId && managedTeams[0]) setTeamId(managedTeams[0].teamId);
  }, [managedTeams, teamId]);

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    setMembersLoading(true);
    setError('');
    setMemberId('');
    authedGet<TeamDetailResponse>(`/api/teams/${teamId}`)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok || !res.data.team) {
          setError(plainError(res.data.error, 'Could not load the team. Close this sheet and try again.'));
          return;
        }
        setMembers(res.data.team.members.filter((member) => !member.isViewer));
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the team.');
      })
      .finally(() => {
        if (!cancelled) setMembersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  async function submit() {
    if (busy) return;
    setError('');
    setNotice('');
    if (!teamId) {
      setError('Choose a team.');
      return;
    }
    if (!memberId) {
      setError('Choose a teammate.');
      return;
    }
    if (item.kind !== 'task' && !item.id) {
      setError('This item cannot be given yet.');
      return;
    }
    const target = members.find((member) => member.userId === memberId);
    const targetName = target?.displayName || target?.email || 'your teammate';
    setBusy(true);
    try {
      if (item.kind === 'task') {
        const res = await authedSend<{ offer?: unknown; error?: string }>(
          `/api/teams/${teamId}/offers`,
          'POST',
          {
            targetUserId: memberId,
            title: item.title.trim(),
            notes: item.notes ?? undefined,
            suggestedMins: item.estimateMins ?? undefined,
            ...(item.id ? { taskId: item.id } : {}),
          }
        );
        if (!res.ok) {
          setError(plainError(res.data.error, 'Could not send the task. Try again.'));
          return;
        }
        if (item.id && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('dokkit:team-task-pushed', {
              detail: { taskId: item.id },
            })
          );
        }
        const message = `Task sent to ${targetName}. It is in their Today now and has left your plate.`;
        setNotice(message);
        onSent?.(message);
      } else {
        const res = await authedSend<{ assignment?: unknown; error?: string }>(
          `/api/teams/${teamId}/work`,
          'POST',
          { kind: item.kind, targetUserId: memberId, itemId: item.id }
        );
        if (!res.ok) {
          setError(plainError(res.data.error, 'Could not give the work. Try again.'));
          return;
        }
        const message =
          item.kind === 'job'
            ? `Job given to ${targetName}. It shows in their Jobs screen.`
            : `Meeting given to ${targetName}. It shows in their Meetings screen.`;
        setNotice(message);
        onSent?.(message);
      }
    } catch {
      setError('Could not send this to your teammate.');
    } finally {
      setBusy(false);
    }
  }

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="quick-actions__backdrop"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        if (Date.now() - openedAtRef.current < 450) return;
        onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="quick-actions team-actions"
        role="dialog"
        aria-modal="true"
        aria-label={`Team actions for ${item.title}`}
        data-testid="team-action-sheet"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="quick-actions__header">
          <div>
            <span className="quick-actions__eyebrow">TEAM ACTIONS</span>
            <h2>{teamActionLabel(item.kind)}</h2>
          </div>
          <SheetDismiss onDismiss={onClose} label="Close team actions" autoFocus />
        </header>

        <p className="team-actions__item">{item.title}</p>

        {managedTeams.length === 0 ? (
          <p className="team-actions__error" role="alert">
            Only a team owner or admin can give work.
          </p>
        ) : notice ? (
          <div className="team-actions__done" role="status">
            <p>{notice}</p>
            <button type="button" className="btn btn-steel" onClick={onClose}>
              Close
            </button>
          </div>
        ) : (
          <>
            <label className="team-actions__field">
              <span>Team</span>
              <select
                className="team-actions__input"
                value={teamId}
                onChange={(event) => setTeamId(event.target.value)}
                disabled={busy || managedTeams.length < 2}
              >
                {managedTeams.map((team: ActiveTeam) => (
                  <option key={team.teamId} value={team.teamId}>
                    {team.teamName}
                  </option>
                ))}
              </select>
            </label>

            <label className="team-actions__field">
              <span>Teammate</span>
              <select
                className="team-actions__input"
                value={memberId}
                onChange={(event) => setMemberId(event.target.value)}
                disabled={busy || membersLoading || members.length === 0}
                aria-label="Teammate"
              >
                <option value="">
                  {membersLoading ? 'Loading teammates…' : 'Choose a teammate'}
                </option>
                {members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.displayName || member.email || 'Teammate'}
                  </option>
                ))}
              </select>
            </label>

            {item.kind === 'task' ? (
              <p className="team-actions__hint">
                It lands in their Today now, marked new. They accept it there, and it leaves your plate.
              </p>
            ) : (
              <p className="team-actions__hint">
                A private copy goes into their own{' '}
                {item.kind === 'job' ? 'Jobs' : 'Meetings'} screen. Your original row stays private.
              </p>
            )}

            {error ? (
              <p className="team-actions__error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="team-actions__buttons">
              <button
                type="button"
                className="btn btn-steel"
                disabled={busy || !memberId || membersLoading}
                onClick={() => void submit()}
              >
                {busy ? 'Sending…' : actionVerb(item.kind)}
              </button>
              <button type="button" className="btn" onClick={onClose} disabled={busy}>
                Cancel
              </button>
            </div>
          </>
        )}
      </section>
    </div>,
    document.body
  );
}

/** The same team action in an item's own sheet or menu. Hidden with no team role. */
export function TeamItemAction({
  item,
  label,
  className = 'btn',
}: {
  item: TeamActionItem;
  label?: string;
  className?: string;
}): ReactNode {
  const { managedTeams } = useTeamsNav();
  const [open, setOpen] = useState(false);
  if (managedTeams.length === 0) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        data-testid="team-item-action"
      >
        {label ?? teamActionLabel(item.kind)}
      </button>
      {open ? (
        <TeamActionSheet item={item} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
