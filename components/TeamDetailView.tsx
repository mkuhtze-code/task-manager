'use client';

import { useState } from 'react';
import { authedSend } from '@/lib/authedFetch';
import type { TeamDetail, TeamMemberDetail } from '@/lib/teams/readModel';

type MemberResponse = { team?: TeamDetail; error?: string };

function roleText(member: TeamMemberDetail): string {
  if (member.isOwner) return 'Owner';
  return member.role === 'admin' ? 'Admin' : 'Member';
}

function nameText(member: TeamMemberDetail): string {
  return member.displayName || member.email || 'Teammate';
}

/** The team home: name, your role, seats and the active members. */
export default function TeamDetailView({
  team,
  onChange,
}: {
  team: TeamDetail;
  onChange?: (team: TeamDetail) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const viewerText =
    team.viewerRole === 'owner'
      ? 'the owner'
      : team.viewerRole === 'admin'
        ? 'an admin'
        : 'a member';

  function canManage(member: TeamMemberDetail): boolean {
    return (
      team.canManageMembers &&
      !member.isOwner &&
      !member.isViewer &&
      (team.isOwner || member.role === 'member')
    );
  }

  async function run(
    member: TeamMemberDetail,
    method: 'PATCH' | 'DELETE',
    body: unknown,
    message: string
  ) {
    setBusyId(member.userId);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<MemberResponse>(
        `/api/teams/${team.id}/members/${member.userId}`,
        method,
        body
      );
      if (!res.ok || !res.data.team) {
        setError(res.data.error || 'Could not update this member.');
        return;
      }
      onChange?.(res.data.team);
      setNotice(message);
      setConfirmId(null);
    } catch {
      setError('Could not update this member.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="team-detail">
      <h1 className="team-title">{team.name}</h1>
      <p className="team-meta">
        You are {viewerText}. {team.activeSeats} active{' '}
        {team.activeSeats === 1 ? 'seat' : 'seats'}.
      </p>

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

      <section className="account-card team-card">
        <h2 className="account-card-heading">Members</h2>
        <ul className="team-member-list">
          {team.members.map((member) => (
            <li key={member.userId} className="team-member">
              <div className="team-member-main">
                <strong className="team-member-name">
                  {nameText(member)}
                  {member.isViewer ? <span className="team-you">You</span> : null}
                </strong>
                {member.email && member.email !== nameText(member) ? (
                  <span className="team-member-email">{member.email}</span>
                ) : null}
              </div>
              <div className="team-member-side">
                <span className="team-member-role">{roleText(member)}</span>
                {canManage(member) ? (
                  <div className="team-member-actions">
                    <button
                      type="button"
                      className="team-action"
                      disabled={busyId !== null}
                      aria-label={`${
                        member.role === 'admin' ? 'Make member' : 'Make admin'
                      } ${nameText(member)}`}
                      onClick={() =>
                        run(
                          member,
                          'PATCH',
                          { role: member.role === 'admin' ? 'member' : 'admin' },
                          'Role updated.'
                        )
                      }
                    >
                      {member.role === 'admin' ? 'Make member' : 'Make admin'}
                    </button>
                    {confirmId === member.userId ? (
                      <>
                        <button
                          type="button"
                          className="team-action team-action-danger"
                          disabled={busyId !== null}
                          aria-label={`Confirm remove ${nameText(member)}`}
                          onClick={() =>
                            run(member, 'DELETE', undefined, 'Member removed.')
                          }
                        >
                          Confirm remove
                        </button>
                        <button
                          type="button"
                          className="team-action"
                          disabled={busyId !== null}
                          onClick={() => setConfirmId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="team-action team-action-danger"
                        disabled={busyId !== null}
                        aria-label={`Remove ${nameText(member)}`}
                        onClick={() => setConfirmId(member.userId)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
