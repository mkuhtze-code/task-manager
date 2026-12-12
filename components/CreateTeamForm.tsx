'use client';

import { useState } from 'react';
import { authedSend } from '@/lib/authedFetch';

type CreateResponse = { team?: { id: string; name: string }; error?: string };

/**
 * Create one team. The caller becomes the only owner. The list reloads after
 * the route confirms the team, so the new row comes from the server.
 */
export default function CreateTeamForm({
  onCreated,
}: {
  onCreated?: (name: string) => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trimmed = name.trim();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await authedSend<CreateResponse>('/api/teams', 'POST', {
        name: trimmed,
      });
      if (!res.ok || !res.data.team) {
        setError(res.data.error || 'Could not create the team.');
        return;
      }
      setName('');
      onCreated?.(res.data.team.name);
    } catch {
      setError('Could not create the team.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="account-form account-create-team" onSubmit={submit}>
      <p className="account-card-kicker">New team</p>
      <label className="account-field">
        <span>Team name</span>
        <input
          className="account-input"
          type="text"
          value={name}
          maxLength={100}
          required
          placeholder="Crew"
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button
        type="submit"
        className="btn btn-steel"
        disabled={busy || !trimmed}
      >
        {busy ? 'Creating…' : 'Create team'}
      </button>
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
