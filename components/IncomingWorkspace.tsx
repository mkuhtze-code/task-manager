'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';
import { supabase } from '@/lib/supabaseClient';

type ProposalItem = {
  proposalId: string;
  status?: string;
  operation?: string;
  summary?: string;
  selected?: boolean;
  blocked?: boolean;
  blockReason?: string | null;
  jobName?: string | null;
  surfaceDate?: string | null;
  intendedTime?: string | null;
  dueDate?: string | null;
  timeRole?: string | null;
  locationText?: string | null;
};
type ProposalBatch = {
  id: string;
  source: string;
  raw_text: string;
  proposals: ProposalItem[];
  status: 'needs_review' | 'approved' | 'committed' | 'expired' | 'cancelled';
  created_at: string;
  expires_at: string;
};
type Mailbox = { address: string; allow_from?: string[] | null; created_at: string } | null;

export default function IncomingWorkspace() {
  const [batches, setBatches] = useState<ProposalBatch[]>([]);
  const [selectionByBatch, setSelectionByBatch] = useState<Record<string, string[]>>({});
  const [mailbox, setMailbox] = useState<Mailbox>(null);
  const [loading, setLoading] = useState(true);
  const [mailLoading, setMailLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [mailBusy, setMailBusy] = useState(false);
  const [mailFrom, setMailFrom] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadBatches = useCallback(async () => {
    const result = await authedGet<{ proposals?: ProposalBatch[]; error?: string }>('/api/incoming/proposals');
    if (!result.ok) throw new Error(result.data.error || 'Could not load incoming work.');
    setBatches(result.data.proposals ?? []);
  }, []);

  const loadMailbox = useCallback(async () => {
    setMailLoading(true);
    try {
      const result = await authedGet<{ mailbox?: Mailbox; error?: string }>('/api/integrations/email/mailbox');
      if (!result.ok) throw new Error(result.data.error || 'Could not load the inbound address.');
      setMailbox(result.data.mailbox ?? null);
      setMailFrom((result.data.mailbox?.allow_from ?? []).join(', '));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the inbound address.');
    } finally {
      setMailLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try { await loadBatches(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load incoming work.'); }
    finally { setLoading(false); }
  }, [loadBatches]);

  useEffect(() => { void refresh(); void loadMailbox(); }, [refresh, loadMailbox]);

  async function createMailbox() {
    setMailBusy(true); setError(''); setNotice('');
    try {
      const result = await authedFetch('/api/integrations/email/mailbox', {});
      if (!result?.address) throw new Error(result?.error || 'Could not create the inbound address.');
      setMailbox({ address: result.address, allow_from: null, created_at: new Date().toISOString() });
      setMailFrom('');
      setNotice('Your Dokkit inbound address is ready.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the inbound address.');
    } finally { setMailBusy(false); }
  }


  async function rotateMailbox() {
    if (!window.confirm('Rotate this address? The old address will stop accepting email.')) return;
    setMailBusy(true); setError(''); setNotice('');
    try {
      const result = await authedFetch('/api/integrations/email/mailbox/rotate', {});
      if (!result?.address) throw new Error(result?.error || 'Could not rotate the inbound address.');
      setMailbox((current) => current ? { ...current, address: result.address, allow_from: null, created_at: new Date().toISOString() } : current);
      setNotice('Inbound address rotated. The previous address is no longer active.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not rotate the inbound address.');
    } finally { setMailBusy(false); }
  }

  async function saveAllowFrom() {
    setMailBusy(true); setError(''); setNotice('');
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save sender rule.');
    } finally { setMailBusy(false); }
  }

  async function copyAddress() {
    if (!mailbox?.address) return;
    try { await navigator.clipboard.writeText(mailbox.address); setNotice('Inbound address copied.'); }
    catch { setError('Clipboard access failed. Select and copy the address manually.'); }
  }

  function selectedProposalIds(batch: ProposalBatch) {
    return selectionByBatch[batch.id] ?? (batch.proposals ?? [])
      .filter((item) => item.status !== 'created' && item.status !== 'excluded' && item.selected !== false && !item.blocked)
      .map((item) => item.proposalId);
  }

  function toggleProposal(batch: ProposalBatch, proposalId: string, checked: boolean) {
    const current = selectedProposalIds(batch);
    setSelectionByBatch((previous) => ({
      ...previous,
      [batch.id]: checked ? [...current, proposalId] : current.filter((id) => id !== proposalId),
    }));
  }

  async function approveAndCommit(batch: ProposalBatch) {
    if (busyId) return;
    const selectedIds = selectedProposalIds(batch);
    if (selectedIds.length === 0) {
      setError('Select at least one proposal before adding work to Dokkit.');
      return;
    }
    setBusyId(batch.id); setError(''); setNotice('');
    try {
      const approval = await authedFetch('/api/incoming/proposals/' + batch.id + '/approve', { selectedProposalIds: selectedIds });
      if (!approval?.approved) throw new Error(approval?.error || 'Approval could not be recorded.');
      const result = await authedFetch('/api/incoming/proposals/' + batch.id + '/commit', { confirmed: true });
      if (result?.status === 'committed') {
        setNotice('Approved work has been added to Dokkit.');
      } else if (result?.status === 'partially_committed') {
        setNotice(result.committed > 0 ? 'Some work was added. The remaining items still need review or can be deselected.' : 'Nothing was added. The selected proposals need clarification; deselect any you do not want to add.');
      } else {
        throw new Error(result?.error || 'The approved work could not be committed.');
      }
      await loadBatches();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not complete this incoming batch.');
      await loadBatches().catch(() => undefined);
    } finally { setBusyId(''); }
  }

  return (
    <section className="incoming-page" aria-labelledby="incoming-title">
      <header className="incoming-page__header">
        <div>
          <span className="incoming-page__eyebrow">DOKKIT WORKSPACE · INBOUND</span>
          <h1 id="incoming-title">Incoming</h1>
          <p>Work arriving from email and connected tools lands here first. Review what Dokkit understood, then approve what should become part of your day. Nothing is added without your approval.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void refresh()} disabled={loading}>Refresh</button>
      </header>

      <section className="incoming-page__mailbox" aria-label="Your Dokkit inbound email address">
        <div className="incoming-page__mailbox-copy">
          <span>YOUR DOKKIT EMAIL ADDRESS</span>
          {mailLoading ? <small>Checking your address…</small> : mailbox ? (
            <><strong>{mailbox.address}</strong><small>Forward or BCC work email here. New messages appear below for review.</small></>
          ) : (
            <><strong>No inbound address yet</strong><small>Create a private address to send work directly into this queue.</small></>
          )}
        </div>
        <div className="incoming-page__mailbox-actions">
          {mailbox ? <>
            <button type="button" className="btn btn-steel" onClick={() => void copyAddress()}>Copy address</button>
            <button type="button" className="btn btn-secondary" disabled={mailBusy} onClick={() => void rotateMailbox()}>Rotate address</button>
          </> : (
            <button type="button" className="btn btn-steel" disabled={mailBusy || mailLoading} onClick={() => void createMailbox()}>{mailBusy ? 'Creating…' : 'Create email address'}</button>
          )}
          <Link className="btn btn-secondary" href="/integrations/claude">Claude & MCP</Link>
        </div>
        {mailbox ? <div className="incoming-page__sender-rules">
          <label htmlFor="incoming-allow-from">Accepted senders <span>(comma-separated email addresses)</span></label>
          <div className="incoming-page__sender-row">
            <input id="incoming-allow-from" value={mailFrom} onChange={(event) => setMailFrom(event.target.value)} placeholder="Leave blank to accept any sender" />
            <button type="button" className="btn btn-secondary" disabled={mailBusy} onClick={() => void saveAllowFrom()}>Save sender rule</button>
          </div>
          <small>{mailbox.allow_from?.length ? 'Only these senders can submit work to this address.' : 'Any sender can submit work to this private address. Attachments are not processed.'}</small>
        </div> : null}
      </section>

      <section aria-labelledby="incoming-queue-heading">
        <div className="incoming-page__section-heading">
          <h2 id="incoming-queue-heading">Awaiting your review</h2>
          <span className="incoming-page__count">{batches.length} {batches.length === 1 ? 'batch' : 'batches'}</span>
        </div>
        {loading ? <p className="incoming-page__loading">Loading incoming work…</p> : batches.length ? (
          <div className="incoming-page__list">
            {batches.map((batch) => {
              const proposals = batch.proposals ?? [];
              const selectedIds = selectedProposalIds(batch);
              const actionable = proposals.filter((item) => selectedIds.includes(item.proposalId));
              return (
                <article className="incoming-page__item" key={batch.id}>
                  <div className="incoming-page__item-top">
                    <span className="incoming-page__source">{batch.source} · {proposals.length} {proposals.length === 1 ? 'proposal' : 'proposals'}</span>
                    <span className="incoming-page__status">{batch.status.replace('_', ' ')}</span>
                  </div>
                  <time dateTime={batch.created_at}>{new Date(batch.created_at).toLocaleString()}</time>
                  <p className="incoming-page__raw">{batch.raw_text}</p>
                  <ul className="incoming-page__proposals">
                    {proposals.map((item) => (
                      <li key={item.proposalId} data-blocked={item.blocked ? 'true' : 'false'}>
                        <label className="incoming-page__proposal-select">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.proposalId)}
                            disabled={!!busyId || item.status === 'created' || item.status === 'excluded' || !!item.blocked}
                            onChange={(event) => toggleProposal(batch, item.proposalId, event.target.checked)}
                            aria-label={`Include ${item.summary || 'proposal'} in Dokkit`}
                          />
                          <span>{item.summary || 'Unlabelled proposal'}</span>
                        </label>
                        {item.jobName ? <small>{item.jobName}</small> : null}
                        {item.surfaceDate ? <small>{item.surfaceDate}</small> : null}
                        {item.dueDate ? <small>Due {item.dueDate}</small> : null}
                        {item.intendedTime ? <small>{item.intendedTime}</small> : null}
                        {item.timeRole && item.timeRole !== 'unknown' ? <small>{item.timeRole}</small> : null}
                        {item.locationText ? <small>{item.locationText}</small> : null}
                        {item.blocked ? <small>{item.blockReason || 'Needs clarification'}</small> : null}
                      </li>
                    ))}
                  </ul>
                  <div className="incoming-page__item-footer">
                    <span className="incoming-page__count">{actionable.length} selected · {proposals.filter((item) => item.blocked && item.selected !== false).length} need clarification · Expires {new Date(batch.expires_at).toLocaleDateString()}</span>
                    <button type="button" className="btn btn-steel" disabled={!!busyId || selectedIds.length === 0 || batch.status === 'expired' || batch.status === 'cancelled'} onClick={() => void approveAndCommit(batch)}>
                      {busyId === batch.id ? 'Adding approved work…' : batch.status === 'approved' ? 'Add approved work to Dokkit' : 'Approve & add to Dokkit'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="incoming-page__empty">
            <strong>You’re all caught up.</strong>
            <p>When an email or connected tool sends work to Dokkit, it will appear here. You stay in control of what becomes a task.</p>
          </div>
        )}
      </section>
      {notice ? <p className="incoming-page__notice" role="status">{notice}</p> : null}
      {error ? <p className="incoming-page__error" role="alert">{error}</p> : null}
    </section>
  );
}
