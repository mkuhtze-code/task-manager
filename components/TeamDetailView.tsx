'use client';

import { useState } from 'react';
import { HoldToConfirm } from '@/lib/ui/motion';
import InviteMemberForm from './InviteMemberForm';
import { authedSend } from '@/lib/authedFetch';
import type {
  TeamActivityEntry,
  TeamDetail,
  TeamInviteDetail,
  TeamMemberDetail,
} from '@/lib/teams/readModel';

type MemberResponse = { team?: TeamDetail; error?: string };
type ResendResponse = { emailSent?: boolean; error?: string };
type InvitesResponse = { invites?: TeamInviteDetail[]; error?: string };

function roleText(member: TeamMemberDetail): string {
  if (member.isOwner) return 'Owner';
  return member.role === 'admin' ? 'Admin' : 'Member';
}

function activityDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date not recorded';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function nameText(person: {
  displayName: string | null;
  email: string | null;
}): string {
  return person.displayName || person.email || 'Teammate';
}

function activityText(entry: TeamActivityEntry): string {
  const actor = entry.actorName || entry.actorEmail || 'A teammate';
  const target = entry.targetName || entry.targetEmail || 'a teammate';
  const role = entry.role === 'admin' ? 'an admin' : 'a member';

  switch (entry.action) {
    case 'team_created':
      return `${actor} created the team.`;
    case 'member_invited':
      return `${actor} invited ${target} as ${role}.`;
    case 'invite_accepted':
      return `${actor} joined the team.`;
    case 'invite_declined':
      return `${actor} declined the invite.`;
    case 'role_changed':
      return `${actor} made ${target} ${role}.`;
    case 'member_removed':
      return `${actor} removed ${target}.`;
    case 'invite_cancelled':
      return `${actor} cancelled the invite to ${target}.`;
    case 'task_offered':
      return `${actor} offered ${target} a task.`;
    case 'task_offer_accepted':
      return `${actor} accepted a task from ${target}.`;
    case 'task_offer_declined':
      return `${actor} declined a task from ${target}.`;
    case 'task_offer_cancelled':
      return `${actor} cancelled the task offer to ${target}.`;
    case 'work_assigned':
      return `${actor} gave ${target} work.`;
    case 'work_cancelled':
      return `${actor} cancelled work for ${target}.`;
  }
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
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [confirmInviteId, setConfirmInviteId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const pendingInvites = team.pendingInvites ?? [];
  const activity = team.activity ?? [];
  const viewerId =
    team.members.find((member) => member.isViewer)?.userId ?? team.ownerId;

  const viewerText =
    team.viewerRole === 'owner'
      ? 'the owner'
      : team.viewerRole === 'admin'
        ? 'an admin'
        : 'a member';
  const seatsFull = team.seatLimit > 0 && team.activeSeats >= team.seatLimit;
  const freeSeat = team.seatLimit > team.activeSeats;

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

  /** Put a sent invite in the pending list from the route value, no refetch. */
  function addInvite(invite: TeamInviteDetail) {
    setError('');
    onChange?.({
      ...team,
      pendingInvites: [...pendingInvites, invite].sort((a, b) =>
        nameText(a).localeCompare(nameText(b))
      ),
    });
    setNotice(`Invite sent to ${nameText(invite)}.`);
  }

  async function resend(invite: TeamInviteDetail) {
    setInviteBusyId(invite.userId);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<ResendResponse>(
        `/api/teams/${team.id}/invites/${invite.userId}`,
        'POST',
        {}
      );
      if (!res.ok) {
        setError(res.data.error || 'Could not resend this invite.');
        return;
      }
      setNotice(
        res.data.emailSent
          ? 'Invite sent again.'
          : 'The email did not send. The invite is still here.'
      );
    } catch {
      setError('Could not resend this invite.');
    } finally {
      setInviteBusyId(null);
    }
  }

  async function cancelInvite(invite: TeamInviteDetail) {
    setInviteBusyId(invite.userId);
    setNotice('');
    setError('');
    try {
      const res = await authedSend<InvitesResponse>(
        `/api/teams/${team.id}/invites/${invite.userId}`,
        'DELETE'
      );
      if (!res.ok) {
        setError(res.data.error || 'Could not cancel this invite.');
        return;
      }
      onChange?.({
        ...team,
        pendingInvites:
          res.data.invites ??
          pendingInvites.filter((row) => row.userId !== invite.userId),
      });
      setNotice('Invite cancelled.');
      setConfirmInviteId(null);
    } catch {
      setError('Could not cancel this invite.');
    } finally {
      setInviteBusyId(null);
    }
  }

  return (
    <div className="team-detail">
      <h1 className="team-title">{team.name}</h1>
      <p className="team-meta">
        You are {viewerText}.{' '}
        {team.seatLimit > 0
          ? `${team.activeSeats} of ${team.seatLimit} seats used.`
          : `${team.activeSeats} active ${
              team.activeSeats === 1 ? 'seat' : 'seats'
            }.`}
      </p>
      <p className="team-meta">
        This page is for setup only: invite, role, remove and cancel invite.{' '}
        <a href="/teams" className="team-home-link">
          Open the Teams tab
        </a>
      </p>

      {seatsFull ? (
        <p className="team-seat-limit" role="status">
          All seats are in use. Remove a member to free one.
        </p>
      ) : null}
      {team.seatLimit === 0 ? (
        <p className="team-seat-limit">
          This team has no seat allowance on the current plan.
        </p>
      ) : null}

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
            <li key={member.userId} className="team-member motion-lift-tilt">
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
                        <HoldToConfirm
                          className="team-action team-action-danger"
                          disabled={busyId !== null}
                          aria-label={`Confirm remove ${nameText(member)}`}
                          hint="Hold"
                          onClickFallback={() =>
                            run(member, 'DELETE', undefined, 'Member removed.')
                          }
                          onConfirm={() =>
                            run(member, 'DELETE', undefined, 'Member removed.')
                          }
                        >
                          Confirm remove
                        </HoldToConfirm>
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

      {team.canManageMembers ? (
        <section className="account-card team-card">
          <h2 className="account-card-heading">Pending invites</h2>
          {freeSeat ? (
            <InviteMemberForm teamId={team.id} onInvited={addInvite} />
          ) : null}
          {pendingInvites.length === 0 ? (
            <p className="team-empty">No pending invites.</p>
          ) : (
            <ul className="team-member-list">
              {pendingInvites.map((invite) => {
                const inviteName = nameText(invite);
                return (
                  <li key={invite.userId} className="team-member motion-lift-tilt">
                    <div className="team-member-main">
                      <strong className="team-member-name">{inviteName}</strong>
                      {invite.email && invite.email !== inviteName ? (
                        <span className="team-member-email">{invite.email}</span>
                      ) : null}
                    </div>
                    <div className="team-member-side">
                      <span className="team-member-role">
                        {invite.role === 'admin' ? 'Admin' : 'Member'}
                      </span>
                      <div className="team-member-actions">
                        <button
                          type="button"
                          className="team-action"
                          disabled={inviteBusyId !== null}
                          aria-label={`Resend invite to ${inviteName}`}
                          onClick={() => resend(invite)}
                        >
                          Resend
                        </button>
                        {confirmInviteId === invite.userId ? (
                          <>
                            <button
                              type="button"
                              className="team-action team-action-danger"
                              disabled={inviteBusyId !== null}
                              aria-label={`Confirm cancel invite to ${inviteName}`}
                              onClick={() => cancelInvite(invite)}
                            >
                              Confirm cancel
                            </button>
                            <button
                              type="button"
                              className="team-action"
                              disabled={inviteBusyId !== null}
                              onClick={() => setConfirmInviteId(null)}
                            >
                              Back
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="team-action team-action-danger"
                            disabled={inviteBusyId !== null}
                            aria-label={`Cancel invite to ${inviteName}`}
                            onClick={() => setConfirmInviteId(invite.userId)}
                          >
                            Cancel invite
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      <section className="account-card team-card">
        <h2 className="account-card-heading">Activity</h2>
        {activity.length === 0 ? (
          <p className="team-empty">No activity yet.</p>
        ) : (
          <ul className="team-activity-list">
            {activity.map((entry) => (
              <li key={entry.id} className="team-activity-item">
                <p className="team-activity-text">{activityText(entry)}</p>
                <time
                  className="team-activity-time"
                  dateTime={entry.createdAt}
                >
                  {activityDate(entry.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
