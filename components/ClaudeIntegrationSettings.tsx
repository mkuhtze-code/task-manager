'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';
import { supabase } from '@/lib/supabaseClient';

type IntegrationKey = {
  id: string;
  name: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

export function ClaudeIntegrationSettings() {
  const [keys, setKeys] = useState<IntegrationKey[]>([]);
  const [name, setName] = useState('Claude');
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [issuedToken, setIssuedToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mailbox, setMailbox] = useState<{address:string;allow_from:string[]|null;created_at:string}|null>(null);
  const [mailFrom, setMailFrom] = useState('');
  const [mailLoading, setMailLoading] = useState(true);
  const [mailBusy, setMailBusy] = useState(false);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await authedGet<{ keys?: IntegrationKey[]; error?: string }>('/api/integrations/claude/keys');
      if (!result.ok) setError(result.data.error || 'Could not load Claude access.');
      else setKeys(result.data.keys ?? []);
    } catch {
      setError('Could not load Claude access.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMailbox = useCallback(async () => {
    setMailLoading(true);
    try {
      const result = await authedGet<{mailbox?:{address:string;allow_from:string[]|null;created_at:string}|null;error?:string}>('/api/integrations/email/mailbox');
      if (result.ok) { setMailbox(result.data.mailbox ?? null); setMailFrom((result.data.mailbox?.allow_from ?? []).join(', ')); }
    } catch { setError('Could not load the inbound email address.'); }
    finally { setMailLoading(false); }
  }, []);

  useEffect(() => { void loadKeys(); void loadMailbox(); }, [loadKeys, loadMailbox]);

  async function createMailbox() {
    setMailBusy(true); setError('');
    try { const result=await authedFetch('/api/integrations/email/mailbox',{}); if(!result?.address) setError(result?.error||'Could not create mailbox.'); else { setNotice('Inbound address created.'); await loadMailbox(); } }
    catch { setError('Could not create mailbox.'); } finally { setMailBusy(false); }
  }

  async function rotateMailbox() {
    if(!window.confirm('Rotate this address? The old address will stop accepting email.')) return;
    setMailBusy(true); setError('');
    try { const result=await authedFetch('/api/integrations/email/mailbox/rotate',{}); if(!result?.address) setError(result?.error||'Could not rotate mailbox.'); else { setNotice('Inbound address rotated.'); await loadMailbox(); } }
    catch { setError('Could not rotate mailbox.'); } finally { setMailBusy(false); }
  }

  async function saveAllowFrom() {
    setMailBusy(true); setError('');
    const allowFrom=mailFrom.trim()?mailFrom.split(',').map((v)=>v.trim()).filter(Boolean):null;
    try {
      const {data}=await supabase.auth.getSession();
      const response=await fetch(apiUrl('/api/integrations/email/mailbox'),{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token??'')},body:JSON.stringify({allowFrom})});
      const result=await response.json();
      if(!response.ok) setError(result?.error||'Could not save sender rule.'); else { setNotice('Email sender rule saved.'); await loadMailbox(); }
    }
    catch { setError('Could not save sender rule.'); } finally { setMailBusy(false); }
  }

  async function createKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    setIssuedToken('');
    try {
      const result = await authedFetch('/api/integrations/claude/keys', { name: name.trim(), expiresInDays });
      if (!result?.token) {
        setError(result?.error || 'Could not create an integration key.');
        return;
      }
      setIssuedToken(result.token);
      setNotice('Key created. Copy it now; Dokkit will not show it again.');
      await loadKeys();
    } catch {
      setError('Could not create an integration key.');
    } finally {
      setBusy(false);
    }
  }

  async function revokeKey(id: string) {
    if (busy) return;
    setBusy(true);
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
      if (!response.ok) setError(result.error || 'Could not revoke this key.');
      else {
        setNotice('Integration key revoked.');
        setKeys((current) => current.map((key) => key.id === id ? { ...key, revoked_at: new Date().toISOString() } : key));
      }
    } catch {
      setError('Could not revoke this key.');
    } finally {
      setBusy(false);
    }
  }

  async function copyToken() {
    if (!issuedToken) return;
    try {
      await navigator.clipboard.writeText(issuedToken);
      setNotice('Token copied. Store it in Claude’s secure connector settings.');
    } catch {
      setError('Clipboard access failed. Select and copy the token manually.');
    }
  }

  return (
    <section className="claude-settings-page">
      <header className="claude-settings-page__header">
        <span>EXTERNAL ACCESS · ANTHROPIC CLAUDE</span>
        <h1>Claude reads the ledger. Dokkit keeps authority.</h1>
        <p>Create a scoped credential for Claude or a Claude-driven work system. Read access is direct; writes are proposals first and require your approval inside Dokkit.</p>
      </header>

      <p className="claude-settings-page__notice">Incoming email and proposal review now live in Dokkit itself. <Link href="/incoming">Open Incoming →</Link></p>

      <section className="claude-settings-page__panel">
        <div className="claude-settings-page__panel-heading">
          <div><span>01 / ACCESS</span><h2>Create an integration key</h2></div>
          <span className="claude-settings-page__scope">USER-SCOPED</span>
        </div>
        <form className="claude-settings-page__create" onSubmit={createKey}>
          <label>Key name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} /></label>
          <label>Expires in<select value={expiresInDays} onChange={(event) => setExpiresInDays(Number(event.target.value))}>
            <option value={30}>30 days</option><option value={90}>90 days</option><option value={180}>180 days</option><option value={365}>365 days</option>
          </select></label>
          <button className="btn btn-steel" type="submit" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create Claude key'}</button>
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
          <button type="button" className="btn btn-secondary" onClick={() => void loadKeys()} disabled={loading}>Refresh</button>
        </div>
        {loading ? <p>Loading keys…</p> : keys.length ? (
          <div className="claude-settings-page__keys">
            {keys.map((key) => (
              <article key={key.id} className="claude-settings-page__key" data-revoked={!!key.revoked_at}>
                <div><strong>{key.name}</strong><small>Created {new Date(key.created_at).toLocaleDateString()} · {key.scopes.join(', ')}</small><small>{key.last_used_at ? 'Last used ' + new Date(key.last_used_at).toLocaleString() : 'Not used yet'} · Expires {key.expires_at ? new Date(key.expires_at).toLocaleDateString() : 'Never'}</small></div>
                {key.revoked_at ? <span>Revoked</span> : <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void revokeKey(key.id)}>Revoke</button>}
              </article>
            ))}
          </div>
        ) : <p>No Claude keys yet.</p>}
      </section>

      <section className="claude-settings-page__panel">
        <div className="claude-settings-page__panel-heading"><div><span>03 / INBOUND</span><h2>Email into Dokkit</h2></div></div>
        <p>Forward or BCC work email here. Dokkit turns it into proposals you approve. Nothing is saved until you approve.</p>
        {mailLoading ? <p>Loading inbound address…</p> : mailbox ? <>
          <div className="claude-settings-page__token"><strong>Your Dokkit email address</strong><code>{mailbox.address}</code>
            <button type="button" className="btn btn-secondary" onClick={()=>void navigator.clipboard.writeText(mailbox.address).then(()=>setNotice('Address copied.')).catch(()=>setError('Clipboard access failed.'))}>Copy address</button>
            <button type="button" className="btn btn-secondary" disabled={mailBusy} onClick={()=>void rotateMailbox()}>Rotate address</button>
          </div>
          <label>Only accept mail from (comma-separated email addresses)
            <input value={mailFrom} onChange={(event)=>setMailFrom(event.target.value)} placeholder="person@example.com, team@example.com" />
          </label>
          <button type="button" className="btn btn-secondary" disabled={mailBusy} onClick={()=>void saveAllowFrom()}>Save sender rule</button>
          <small>Leave blank to accept mail from any sender. Attachments are ignored.</small>
        </> : <button type="button" className="btn btn-steel" disabled={mailBusy} onClick={()=>void createMailbox()}>{mailBusy?'Creating…':'Create inbound email address'}</button>}
      </section>

      <section className="claude-settings-page__boundary">
        <strong>Remote MCP</strong>
        <p>MCP URL: <code>https://dokkit.space/app/api/mcp</code></p>
        <p>Tools: <code>dokkit_read_day</code>, <code>dokkit_stage_proposals</code>, <code>dokkit_commit_approved_proposals</code>.</p>
        <p>Use the key you just created. The key is not displayed again here.</p>
      </section>
      <section className="claude-settings-page__boundary">
        <strong>Write boundary</strong>
        <p>Claude can stage task proposals through Capture and resolve them against your jobs and places. A proposal is not a task until you open its Dokkit review page and approve the exact changes. Claude cannot approve on your behalf or access the database directly.</p>
        <p>Capacity is returned only when Dokkit has a trustworthy current-day work-window snapshot. Missing capacity is returned as unavailable, never guessed.</p>
      </section>
      {notice ? <p className="claude-settings-page__notice" role="status">{notice}</p> : null}
      {error ? <p className="claude-settings-page__error" role="alert">{error}</p> : null}
    </section>
  );
}
