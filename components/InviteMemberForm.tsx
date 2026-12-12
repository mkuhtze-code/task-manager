'use client';

import { useState } from 'react';
import { authedSend } from '@/lib/authedFetch';
import type { TeamInviteDetail, TeamRole } from '@/lib/teams/readModel';

type InviteResponse = {
  member?: { userId: string; role: TeamRole; status: string };
  error?: string;
};

/**
 * Invite one person. A sent invite joins the pending list from the route value,
 * so a failed refetch cannot hide it. A failed invite keeps the email typed.
 */
export default function InviteMemberForm({
  teamId,
  onInvited,
}: {
  teamId: string;
  onInvited: (invite: TeamInviteDetail) => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('member');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trimmed = email.trim();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await authedSend<InviteResponse>(
        `/api/teams/${teamId}/members`,
        'POST',
        { email: trimmed, role }
      );
      if (!res.ok || !res.data.member) {
        setError(res.data.error || 'Could not invite this person.');
        return;
      }
      setEmail('');
      onInvited({
        userId: res.data.member.userId,
        role: res.data.member.role,
        email: trimmed,
        displayName: null,
      });
    } catch {
      setError('Could not invite this person.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="team-invite-form" onSubmit={submit}>
      <label className="team-field">
        <span>Email</span>
        <input
          className="team-input"
          type="email"
          value={email}
          required
          placeholder="name@example.com"
          disabled={busy}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <label className="team-field team-field--role">
        <span>Role</span>
        <select
          className="team-input"
          value={role}
          disabled={busy}
          onChange={(event) => setRole(event.target.value as TeamRole)}
        >
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </select>
      </label>
      <button
        type="submit"
        className="btn btn-steel team-invite-submit"
        disabled={busy || !trimmed}
      >
        {busy ? 'Sending…' : 'Send invite'}
      </button>
      {error ? (
        <p className="team-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
