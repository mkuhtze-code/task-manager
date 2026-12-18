'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';
import { supabase } from '@/lib/supabaseClient';
import GoogleDriveWorkspaceSettings from '@/components/GoogleDriveWorkspaceSettings';
import CalendarConnections from '@/components/connections/CalendarConnections';

type Mailbox = { address: string; local_part?: string; allow_from?: string[] | null; created_at: string } | null;

export default function ConnectionsWorkspace() {
  const [mailbox, setMailbox] = useState<Mailbox>(null);
  const [mailFrom, setMailFrom] = useState('');
  const [mailboxAlias, setMailboxAlias] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadMailbox = useCallback(async () => {
    setLoading(true);
    try {
      const result = await authedGet<{ mailbox?: Mailbox; error?: string }>('/api/integrations/email/mailbox');
      if (!result.ok) throw new Error(result.data.error || 'Could not load the inbound address.');
      setMailbox(result.data.mailbox ?? null);
      setMailFrom((result.data.mailbox?.allow_from ?? []).join(', '));
      setMailboxAlias(result.data.mailbox?.local_part ?? result.data.mailbox?.address?.split('@')[0] ?? '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the inbound address.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadMailbox(); }, [loadMailbox]);

  async function createMailbox() {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await authedFetch('/api/integrations/email/mailbox', mailboxAlias.trim() ? { localPart: mailboxAlias.trim() } : {});
      if (!result?.address) throw new Error(result?.error || 'Could not create the inbound address.');
      setMailbox({ address: result.address, local_part: result.address.split('@')[0], allow_from: null, created_at: new Date().toISOString() });
      setMailboxAlias(result.address.split('@')[0]);
      setMailFrom('');
      setNotice('Your Dokkit inbound address is ready.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create the inbound address.'); }
    finally { setBusy(false); }
  }

  async function rotateMailbox() {
    if (!window.confirm('Rotate this address? The old address will stop accepting email.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await authedFetch('/api/integrations/email/mailbox/rotate', {});
      if (!result?.address) throw new Error(result?.error || 'Could not rotate the inbound address.');
      setMailbox((current) => current ? { ...current, address: result.address, local_part: result.address.split('@')[0], allow_from: null, created_at: new Date().toISOString() } : current);
      setMailboxAlias(result.address.split('@')[0]);
      setMailFrom('');
      setNotice('Inbound address rotated. The previous address is no longer active.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not rotate the inbound address.'); }
    finally { setBusy(false); }
  }

  async function saveMailboxAlias() {
    if (!mailboxAlias.trim()) { setError('Enter an address name first.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(apiUrl('/api/integrations/email/mailbox'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token ?? '') },
        body: JSON.stringify({ localPart: mailboxAlias.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result?.address) throw new Error(result?.error || 'Could not update the inbound address.');
      setMailbox((current) => current ? { ...current, address: result.address, local_part: result.address.split('@')[0] } : current);
      setMailboxAlias(result.address.split('@')[0]);
      setNotice('Your Dokkit address has been updated.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update the inbound address.'); }
    finally { setBusy(false); }
  }

  async function saveAllowFrom() {
    setBusy(true); setError(''); setNotice('');
    const allowFrom = mailFrom.trim() ? mailFrom.split(',').map((value) => value.trim()).filter(Boolean) : null;
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(apiUrl('/api/integrations/email/mailbox'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token ?? '') },
        body: JSON.stringify({ allowFrom }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || 'Could not save sender rule.');
      setMailbox((current) => current ? { ...current, allow_from: result.allowFrom } : current);
      setNotice('Sender rule saved.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save sender rule.'); }
    finally { setBusy(false); }
  }

  async function copyAddress() {
    if (!mailbox?.address) return;
    try { await navigator.clipboard.writeText(mailbox.address); setNotice('Inbound address copied.'); }
    catch { setError('Clipboard access failed. Select and copy the address manually.'); }
  }

  return (
    <section className="incoming-page connections-page" aria-labelledby="connections-title">
      <header className="incoming-page__header">
        <div><span className="incoming-page__eyebrow">DOKKIT SYSTEM · CONNECTED SERVICES</span><h1 id="connections-title">Connections</h1><p>Manage the services that can send information into Dokkit. Connected services can stage proposals; you retain control over what is added.</p></div>
      </header>
      <div className="connections-page__columns">
      <CalendarConnections />
      <section className="incoming-page__mailbox connections-page__source connections-page__email" aria-label="Inbound email connection">
        <div className="incoming-page__mailbox-copy">
          <span>EMAIL INTAKE</span>
          {loading ? <small>Checking your address…</small> : mailbox ? <><strong>{mailbox.address}</strong><small>Forward or BCC work email here. Messages appear in Incoming for your review.</small></> : <><strong>No inbound address yet</strong><small>Create a personal address such as milesk@inbox.dokkit.space.</small></>}
        </div>
        <div className="incoming-page__mailbox-actions">
          {mailbox ? <><button type="button" className="btn btn-steel" onClick={() => void copyAddress()}>Copy address</button><button type="button" className="btn btn-danger" disabled={busy} onClick={() => void rotateMailbox()}>Rotate address</button></> : null}
        </div>
        {!loading ? <div className="incoming-page__sender-rules"><label htmlFor="connections-mailbox-alias">Personal address <span>(letters, numbers, dots or hyphens)</span></label><div className="incoming-page__sender-row"><input id="connections-mailbox-alias" value={mailboxAlias} onChange={(event) => setMailboxAlias(event.target.value)} placeholder="milesk" maxLength={30} /><button type="button" className="btn btn-secondary" disabled={busy || !mailboxAlias.trim()} onClick={() => void (mailbox ? saveMailboxAlias() : createMailbox())}>{mailbox ? 'Save address' : 'Create address'}</button></div><small>Your address will end in @inbox.dokkit.space. Address names must be unique.</small></div> : null}
        {mailbox ? <div className="incoming-page__sender-rules"><label htmlFor="connections-allow-from">Accepted senders <span>(comma-separated email addresses)</span></label><div className="incoming-page__sender-row"><input id="connections-allow-from" value={mailFrom} onChange={(event) => setMailFrom(event.target.value)} placeholder="Leave blank to accept any sender" /><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void saveAllowFrom()}>Save sender rule</button></div><small>{mailbox.allow_from?.length ? 'Only these senders can submit work to this address.' : 'Any sender can submit work to this private address. Attachments are not processed.'}</small></div> : null}
      </section>
      <GoogleDriveWorkspaceSettings />
      <section className="incoming-page__mailbox connections-page__source connections-page__agent">
        <div className="incoming-page__mailbox-copy"><span>AI ASSISTANTS & MCP</span><strong>Claude and connected agents</strong><small>Manage OAuth access, legacy API keys and the Dokkit MCP connection.</small></div>
        <div className="incoming-page__mailbox-actions"><Link className="btn btn-steel" href="/integrations/claude">Manage Claude & MCP</Link></div>
      </section>
      <p className="incoming-page__notice">All incoming email and agent proposals are reviewed in <Link href="/incoming">Incoming</Link>. Connections cannot approve or create work without your confirmation.</p>
      {notice ? <p className="incoming-page__notice" role="status">{notice}</p> : null}
      {error ? <p className="incoming-page__error" role="alert">{error}</p> : null}
      </div>
    </section>
  );
}
