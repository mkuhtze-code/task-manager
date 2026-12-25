'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';
import { supabase } from '@/lib/supabaseClient';
import GoogleDriveWorkspaceSettings from '@/components/GoogleDriveWorkspaceSettings';
import CalendarConnections from '@/components/connections/CalendarConnections';
import AutoSaveStatus from '@/components/AutoSaveStatus';
import { useAutoSave } from '@/lib/ui/useAutoSave';
import { confirmLeaveWithSave, useLeaveGuard } from '@/lib/ui/leaveGuard';
import { requestConfirm } from '@/lib/ui/confirm';

type Mailbox = { address: string; local_part?: string; allow_from?: string[] | null; created_at: string } | null;

/** Never put a raw server, database or JSON message on screen. */
function plainError(cause: unknown, fallback: string): string {
  const text = cause instanceof Error ? cause.message.trim() : '';
  if (!text || text.length > 140 || /[{}\[\]]|\bError:|PGRST|JWT|SQL|failed to|\b[45]\d\d\b/i.test(text)) return fallback;
  return /[.!?]$/.test(text) ? text : text + '.';
}

export default function ConnectionsWorkspace() {
  const router = useRouter();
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
      if (!result.ok) throw new Error(plainError(new Error(result.data.error || ''), 'Could not load the inbound address. Refresh and try again.'));
      setMailbox(result.data.mailbox ?? null);
      setMailFrom((result.data.mailbox?.allow_from ?? []).join(', '));
      setMailboxAlias(result.data.mailbox?.local_part ?? result.data.mailbox?.address?.split('@')[0] ?? '');
    } catch (cause) {
      setError(plainError(cause, 'Could not load the inbound address. Refresh and try again.'));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadMailbox(); }, [loadMailbox]);

  async function patchMailbox(body: Record<string, unknown>) {
    const { data } = await supabase.auth.getSession();
    const response = await fetch(apiUrl('/api/integrations/email/mailbox'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token ?? '') },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(plainError(new Error(result?.error || ''), 'Could not save this change. Try again.'));
    return result;
  }

  const savedAlias = mailbox?.local_part ?? mailbox?.address?.split('@')[0] ?? '';
  const savedAllowFrom = mailbox ? (mailbox.allow_from ?? []).join(', ') : mailFrom;

  const saveAlias = useCallback(async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) throw new Error('Enter an address name first.');
    let result: { address?: string };
    try { result = await patchMailbox({ localPart: trimmed }); }
    catch (cause) { throw new Error(plainError(cause, 'Could not save the address name. Try again.')); }
    const address = result?.address;
    if (!address) throw new Error('Could not save the address name. Try again.');
    const localPart = String(address).split('@')[0];
    setMailbox((current) => current ? { ...current, address, local_part: localPart } : current);
    setMailboxAlias(localPart);
  }, []);

  const saveAllowFrom = useCallback(async (value: string) => {
    const allowFrom = value.trim() ? value.split(',').map((item) => item.trim()).filter(Boolean) : null;
    let result: { allowFrom?: unknown };
    try { result = await patchMailbox({ allowFrom }); }
    catch (cause) { throw new Error(plainError(cause, 'Could not save accepted senders. Try again.')); }
    const next = Array.isArray(result?.allowFrom) ? result.allowFrom as string[] : allowFrom;
    setMailbox((current) => current ? { ...current, allow_from: next } : current);
    setMailFrom((next ?? []).join(', '));
  }, []);

  // Address name and accepted senders save on their own after a short pause and
  // on blur. A failed save keeps the typed value and shows the error inline.
  const aliasAuto = useAutoSave({ value: mailboxAlias, savedValue: mailbox ? savedAlias : mailboxAlias, save: saveAlias });
  const allowAuto = useAutoSave({ value: mailFrom, savedValue: savedAllowFrom, save: saveAllowFrom });

  const flushAll = useCallback(async () => {
    const aliasSaved = await aliasAuto.flush();
    const allowSaved = await allowAuto.flush();
    return aliasSaved && allowSaved;
  }, [aliasAuto, allowAuto]);

  useLeaveGuard({ dirty: aliasAuto.dirty || allowAuto.dirty, save: flushAll });

  async function goBack() {
    const leave = await confirmLeaveWithSave();
    if (!leave) return;
    let cameFromApp = false;
    try {
      if (document.referrer) {
        const previous = new URL(document.referrer);
        cameFromApp = previous.origin === window.location.origin && previous.pathname !== window.location.pathname;
      }
    } catch { cameFromApp = false; }
    if (cameFromApp) router.back();
    else router.push('/');
  }

  async function exitToToday() {
    const leave = await confirmLeaveWithSave();
    if (leave) router.push('/');
  }

  async function createMailbox() {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await authedFetch('/api/integrations/email/mailbox', mailboxAlias.trim() ? { localPart: mailboxAlias.trim() } : {});
      if (!result?.address) throw new Error(plainError(new Error(result?.error || ''), 'Could not create the inbound address. Try again.'));
      setMailbox({ address: result.address, local_part: result.address.split('@')[0], allow_from: null, created_at: new Date().toISOString() });
      setMailboxAlias(result.address.split('@')[0]);
      setMailFrom('');
      setNotice('Your Dokkit inbound address is ready.');
    } catch (cause) { setError(plainError(cause, 'Could not create the inbound address. Try again.')); }
    finally { setBusy(false); }
  }

  async function rotateMailbox() {
    if (!(await requestConfirm({ message: `Rotate ${mailbox?.address ?? 'this inbound address'}? The old address will stop accepting email.`, title: 'Rotate inbound address', confirmLabel: 'Rotate address', cancelLabel: 'Keep address' }))) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await authedFetch('/api/integrations/email/mailbox/rotate', {});
      if (!result?.address) throw new Error(plainError(new Error(result?.error || ''), 'Could not rotate the inbound address. Try again.'));
      setMailbox((current) => current ? { ...current, address: result.address, local_part: result.address.split('@')[0], allow_from: null, created_at: new Date().toISOString() } : current);
      setMailboxAlias(result.address.split('@')[0]);
      setMailFrom('');
      setNotice('Inbound address rotated. The previous address is no longer active.');
    } catch (cause) { setError(plainError(cause, 'Could not rotate the inbound address. Try again.')); }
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
        <div className="incoming-page__identity">
          <button type="button" className="incoming-page__back connections-page__back" onClick={() => void goBack()}>
            <span aria-hidden="true">←</span><span>Back</span>
          </button>
          <span className="incoming-page__eyebrow">DOKKIT SYSTEM · CONNECTED SERVICES</span>
          <h1 id="connections-title">Connections</h1>
          <p>Manage the services that can send information into Dokkit. Connected services can stage proposals; you retain control over what is added.</p>
          <p className="settings-help" style={{ margin: '8px 0 0' }}>Back saves your changes, then goes back. Done saves your changes, then returns to Today.</p>
        </div>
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
        {!loading ? <div className="incoming-page__sender-rules">
          <label htmlFor="connections-mailbox-alias">Personal address <span>(letters, numbers, dots or hyphens)</span></label>
          <div className={`incoming-page__sender-row${mailbox ? ' incoming-page__sender-row--auto' : ''}`}>
            <input
              id="connections-mailbox-alias"
              value={mailboxAlias}
              onChange={(event) => setMailboxAlias(event.target.value)}
              onBlur={() => { if (mailbox) void aliasAuto.flush(); }}
              placeholder="milesk"
              maxLength={30}
            />
            {mailbox ? null : <button type="button" className="btn btn-secondary" disabled={busy || !mailboxAlias.trim()} onClick={() => void createMailbox()}>Create address</button>}
          </div>
          {mailbox ? <AutoSaveStatus status={aliasAuto.status} error={aliasAuto.error} /> : null}
          <small>{mailbox ? 'Your address name saves on its own.' : 'Your address will end in @inbox.dokkit.space. Address names must be unique.'}</small>
        </div> : null}
        {mailbox ? <div className="incoming-page__sender-rules">
          <label htmlFor="connections-allow-from">Accepted senders <span>(comma-separated email addresses)</span></label>
          <div className="incoming-page__sender-row incoming-page__sender-row--auto">
            <input
              id="connections-allow-from"
              value={mailFrom}
              onChange={(event) => setMailFrom(event.target.value)}
              onBlur={() => void allowAuto.flush()}
              placeholder="Leave blank to accept any sender"
            />
          </div>
          <AutoSaveStatus status={allowAuto.status} error={allowAuto.error} />
          <small>{mailbox.allow_from?.length ? 'Only these senders can submit work to this address. Saves on its own.' : 'Any sender can submit work to this private address. Saves on its own. Attachments are not processed.'}</small>
        </div> : null}
      </section>
      <GoogleDriveWorkspaceSettings />
      <section className="incoming-page__mailbox connections-page__source connections-page__agent">
        <div className="incoming-page__mailbox-copy"><span>AI ASSISTANTS & MCP</span><strong>Claude and connected agents</strong><small>Manage OAuth access, legacy API keys and the Dokkit MCP connection.</small></div>
        <div className="incoming-page__mailbox-actions"><Link className="btn btn-steel" href="/integrations/claude">Manage Claude & MCP</Link></div>
      </section>
      <p className="incoming-page__notice">All incoming email and agent proposals are reviewed in <Link href="/incoming" className="motion-learn-link">Incoming</Link>. Connections cannot approve or create work without your confirmation.</p>
      {notice ? <p className="incoming-page__notice" role="status">{notice}</p> : null}
      {error ? <p className="incoming-page__error" role="alert">{error}</p> : null}
      </div>
      <div className="connections-page__done">
        <span className="settings-help" style={{ marginRight: 12 }}>Done saves changes and returns to Today.</span>
        <button type="button" className="btn btn-steel ux-button ux-button--primary" onClick={() => void exitToToday()}>Done</button>
      </div>
    </section>
  );
}
