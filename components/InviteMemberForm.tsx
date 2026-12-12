'use client';

import { useState } from 'react';
import type { TeamRole } from '@/lib/teams/readModel';

/**
 * The invite fields for the team screen. The caller owns the request and the
 * pending list, so this form only reports the email and role it collected.
 */
export default function InviteMemberForm({
  busy,
  error,
  onInvite,
}: {
  busy: boolean;
  error: string;
  onInvite: (email: string, role: TeamRole) => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('member');
  const trimmed = email.trim();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || busy) return;
    onInvite(trimmed, role);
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
