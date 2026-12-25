'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';
import { supabase } from '@/lib/supabaseClient';
import { HoldToConfirm, SkeletonSwap } from '@/lib/ui/motion';
import { requestConfirm } from '@/lib/ui/confirm';

type OAuthGrant = { id: string; client_id: string; client_name: string; scopes: string[]; created_at: string; updated_at: string };

type IntegrationKey = {
  id: string;
  name: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

function plainClaudeError(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message.trim() : typeof error === 'string' ? error.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|\{|\}|<html|\b[45]\d\d\b/i.test(text)) return fallback;
  return text;
}

function formatClaudeDate(value: string | null, withTime = false): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return withTime ? date.toLocaleString() : date.toLocaleDateString();
}

const SCOPE_LABELS: Record<string, string> = {
  read: 'Read access',
  write: 'Write access',
  'today:read': 'View Today',
  'tasks:read': 'View tasks',
  'tasks:manage': 'Manage tasks',
  'tasks:delete': 'Delete tasks',
  'jobs:read': 'View jobs',
  'jobs:manage': 'Manage jobs',
  'meetings:read': 'View meetings',
  'meetings:manage': 'Manage meetings',
  'travel:read': 'View travel',
  'travel:manage': 'Manage travel',
  'inbox:read': 'View Incoming',
  'inbox:manage': 'Manage Incoming',
};

function scopeLabels(scopes: string[]): string {
  const labels = Array.from(new Set(scopes.map((scope) => SCOPE_LABELS[scope] || 'Dokkit access')));
  return labels.length ? labels.join(', ') : 'No access listed';
}

export function ClaudeIntegrationSettings() {
  const [keys, setKeys] = useState<IntegrationKey[]>([]);
  const [name, setName] = useState('Claude');
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [issuedToken, setIssuedToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<'' | 'create' | 'revoke' | 'grant'>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [oauthGrants, setOauthGrants] = useState<OAuthGrant[]>([]);
  const [oauthLoading, setOauthLoading] = useState(true);
  const [oauthError, setOauthError] = useState('');
  const [confirmRevokeId, setConfirmRevokeId] = useState('');

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await authedGet<{ keys?: IntegrationKey[]; error?: string }>('/api/integrations/claude/keys');
      if (!result.ok) setError(plainClaudeError(result.data.error, 'Could not load Claude access. Refresh and try again.'));
      else setKeys(result.data.keys ?? []);
    } catch {
      setError('Could not load Claude access. Refresh and try again.');
    } finally {
      setLoading(false);
    }
  }, []);



  const loadOAuthGrants = useCallback(async () => {
    setOauthLoading(true);
    setOauthError('');
    try {
      const oauthApi = (supabase.auth as any).oauth;
      if (!oauthApi?.getUserGrants) throw new Error('Could not load authorised assistants. Refresh and try again.');
      const { data, error } = await oauthApi.getUserGrants();
      if (error) throw error;
      setOauthGrants(Array.isArray(data) ? data : []);
    } catch (error) {
      setOauthError(plainClaudeError(error, 'Could not load authorised assistants. Refresh and try again.'));
    } finally {
      setOauthLoading(false);
    }
  }, []);

  useEffect(() => { void loadKeys(); void loadOAuthGrants(); }, [loadKeys, loadOAuthGrants]);

  async function revokeOAuthGrant(clientId: string, clientName?: string) {
    const assistantName = clientName?.trim() || 'this assistant';
    if (busy || !(await requestConfirm({ message: `Revoke ${assistantName}'s access to Dokkit? Its active sessions and refresh tokens will stop working.`, title: 'Revoke access', confirmLabel: 'Revoke access', cancelLabel: 'Keep access' }))) return;
    setBusy(true);
    setBusyAction('grant');
    setOauthError('');
    try {
      const oauthApi = (supabase.auth as any).oauth;
      const { error } = await oauthApi.revokeGrant(clientId);
      if (error) throw error;
      setNotice(`${assistantName} access revoked.`);
      await loadOAuthGrants();
    } catch (error) {
      setOauthError(plainClaudeError(error, `Could not revoke ${assistantName}. Try again.`));
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  }

  async function createKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setBusyAction('create');
    setError('');
    setNotice('');
    setIssuedToken('');
    try {
      const result = await authedFetch('/api/integrations/claude/keys', { name: name.trim(), expiresInDays });
      if (!result?.token) {
        setError(plainClaudeError(result?.error, 'Could not create an integration key. Try again.'));
        return;
      }
      setIssuedToken(result.token);
      setNotice('Key created. Copy it now; Dokkit will not show it again.');
      await loadKeys();
    } catch {
      setError('Could not create an integration key. Try again.');
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  }

  async function revokeKey(id: string, keyName: string, confirmed = false) {
    if (busy) return;
    if (!confirmed && !(await requestConfirm({ message: `Revoke integration key "${keyName}"? This cannot be undone.`, title: 'Revoke integration key', confirmLabel: 'Revoke key', cancelLabel: 'Keep key' }))) return;
    setConfirmRevokeId('');
    setBusy(true);
    setBusyAction('revoke');
    setError('');
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(apiUrl('/api/integrations/claude/keys'), {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + (data.session?.access_token ?? ''),
        },
        body: JSON.stringify({ id }),
      });
      const result = await response.json();
      if (!response.ok) setError(plainClaudeError(result.error, `Could not revoke "${keyName}". Try again.`));
      else {
        setNotice(`Integration key "${keyName}" revoked.`);
        setKeys((current) => current.map((key) => key.id === id ? { ...key, revoked_at: new Date().toISOString() } : key));
      }
    } catch {
      setError(`Could not revoke "${keyName}". Try again.`);
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  }

  async function copyToken() {
    if (!issuedToken) return;
    try {
      await navigator.clipboard.writeText(issuedToken);
      setNotice('Legacy token copied. Store it only in a secure API-client configuration.');
    } catch {
      setError('Clipboard access failed. Select and copy the token manually.');
    }
  }

  return (
    <section className="claude-settings-page">
      <header className="claude-settings-page__header">
        <span>EXTERNAL ACCESS · ANTHROPIC CLAUDE</span>
        <h1>Claude works in Dokkit. Dokkit keeps the rules.</h1>
        <p>Claude can read your operational ledger and create tasks, jobs and meetings you explicitly ask it to create. Dokkit applies its existing Capture, validation and entitlement paths. Incoming external information remains under your review.</p>
      </header>

      <p className="claude-settings-page__notice">Incoming email and proposal review now live in Dokkit itself. <Link href="/incoming" className="motion-learn-link">Open Incoming <span className="motion-learn-arrow" aria-hidden="true">→</span></Link></p>

      <section className="claude-settings-page__panel">
        <div className="claude-settings-page__panel-heading">
          <div><span>01 / ACCESS</span><h2>Create a legacy API key</h2></div>
          <span className="claude-settings-page__scope">USER-SCOPED</span>
        </div>
        <form className="claude-settings-page__create" onSubmit={createKey}>
          <label>Key name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} /></label>
          <label>Expires in<select value={expiresInDays} onChange={(event) => setExpiresInDays(Number(event.target.value))}>
            <option value={30}>30 days</option><option value={90}>90 days</option><option value={180}>180 days</option><option value={365}>365 days</option>
          </select></label>
          <button className="btn btn-steel" type="submit" disabled={busy || !name.trim()}>{busy && busyAction === 'create' ? 'Creating…' : 'Create Claude key'}</button>
        </form>
        {issuedToken ? (
          <div className="claude-settings-page__token" role="status">
            <strong>Copy this key now</strong>
            <code>{issuedToken}</code>
            <button type="button" className="btn btn-secondary" onClick={() => void copyToken()}>Copy key</button>
            <small>It is shown once and stored only as a hash.</small>
          </div>
        ) : null}
      </section>

      <section className="claude-settings-page__panel">
        <div className="claude-settings-page__panel-heading">
          <div><span>02 / ACTIVE CONNECTIONS</span><h2>Integration keys</h2></div>
          <button type="button" className="btn btn-secondary" onClick={() => void loadKeys()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</button>
        </div>
        <SkeletonSwap loading={loading && keys.length === 0} label="Loading keys" skeleton={<InstrumentLoadingState label="Loading keys" variant="panel" rows={2} />}>
        {keys.length ? (
          <div className="claude-settings-page__keys">
            {keys.map((key) => (
              <article key={key.id} className="claude-settings-page__key" data-revoked={!!key.revoked_at}>
                <div><strong>{key.name}</strong><small>Created {formatClaudeDate(key.created_at) ?? 'date unknown'} · {scopeLabels(key.scopes)}</small><small>{formatClaudeDate(key.last_used_at, true) ? 'Last used ' + formatClaudeDate(key.last_used_at, true) : 'Not used yet'} · Expires {key.expires_at ? formatClaudeDate(key.expires_at) ?? 'date unknown' : 'Never'}</small></div>
                {key.revoked_at ? <span>Revoked</span> : confirmRevokeId === key.id ? (
                  <div className="claude-settings-page__key-actions">
                    <span>Revoke key “{key.name}”? Active sessions will stop.</span>
                    <HoldToConfirm className="btn btn-danger" disabled={busy} hint="Hold" onClickFallback={() => void revokeKey(key.id, key.name)} onConfirm={() => void revokeKey(key.id, key.name, true)}>{busy && busyAction === 'revoke' ? 'Revoking…' : 'Confirm revoke'}</HoldToConfirm>
                    <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setConfirmRevokeId('')}>Cancel</button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setConfirmRevokeId(key.id)}>Revoke</button>
                )}
              </article>
            ))}
          </div>
        ) : <p>No Claude keys yet. Choose Create Claude key above to make one.</p>}
        </SkeletonSwap>
      </section>



      <section className="claude-settings-page__boundary">
        <strong>Claude OAuth connection</strong>
        <p>MCP URL: <code>https://www.dokkit.space/app/api/mcp</code></p>
        <p>Tools include <code>dokkit_read_day</code>, <code>dokkit_list_tasks</code>, <code>dokkit_create_tasks</code>, <code>dokkit_create_job</code>, <code>dokkit_create_meeting</code>, travel trip creation and Incoming operations.</p>
        <p>For Claude, choose Sign in now and use OAuth discovery. You should not need to create or paste an API key. Legacy keys remain available for other clients that cannot use OAuth.</p>
      </section>
      <section className="claude-settings-page__boundary">
        <strong>Write boundary</strong>
        <p>When you directly ask Claude to create tasks, it sends the request through Dokkit Capture, resolves it against your live jobs and places, and commits the resulting tasks in the same operation. Direct job and meeting requests use Dokkit's existing domain APIs and entitlement checks. Trip creation creates the trip and its calendar days atomically, with retry protection. Claude must not create records merely because it is reviewing or summarising information. Email and other external proposals still require your Incoming approval. Claude cannot access the database directly, and permanent deletion is not available through this connection.</p>
        <p>Capacity is returned only when Dokkit has a trustworthy current-day work-window snapshot. Missing capacity is returned as unavailable, never guessed.</p>
      </section>
      {notice ? <p className="claude-settings-page__notice" role="status">{notice}</p> : null}
      {error ? <p className="claude-settings-page__error" role="alert">{error}</p> : null}
    </section>
  );
}
