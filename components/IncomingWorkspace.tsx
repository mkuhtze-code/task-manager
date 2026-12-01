'use client';

import { useCallback, useEffect, useState } from 'react';
import { authedFetch, authedGet } from '@/lib/authedFetch';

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

export default function IncomingWorkspace() {
  const [batches, setBatches] = useState<ProposalBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [batchErrors, setBatchErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [selectedByBatch, setSelectedByBatch] = useState<Record<string, string[]>>({});

  const loadBatches = useCallback(async () => {
    const result = await authedGet<{ proposals?: ProposalBatch[]; error?: string }>('/api/incoming/proposals');
    if (!result.ok) throw new Error(result.data.error || 'Could not load incoming work.');
    setBatches(result.data.proposals ?? []);
    setSelectedByBatch((current) => {
      const next = { ...current };
      for (const batch of result.data.proposals ?? []) {
        if (!next[batch.id]) next[batch.id] = (batch.proposals ?? []).filter((item: ProposalItem) => item.status !== 'created' && item.status !== 'excluded' && !item.blocked && item.selected !== false).map((item: ProposalItem) => item.proposalId);
      }
      return next;
    });
  }, []);


  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try { await loadBatches(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load incoming work.'); }
    finally { setLoading(false); }
  }, [loadBatches]);

  useEffect(() => { void refresh(); }, [refresh]);

  function toggleProposal(batchId: string, proposalId: string, checked: boolean) {
    setSelectedByBatch((current) => {
      const selected = new Set(current[batchId] ?? []);
      if (checked) selected.add(proposalId); else selected.delete(proposalId);
      return { ...current, [batchId]: Array.from(selected) };
    });
  }

  async function approveAndCommit(batch: ProposalBatch) {
    if (busyId) return;
    setBusyId(batch.id); setError(''); setNotice('');
    setBatchErrors((current) => ({ ...current, [batch.id]: '' }));
    try {
      const selectedProposalIds = selectedByBatch[batch.id] ?? [];
      if (selectedProposalIds.length === 0) throw new Error('Select at least one proposal to approve.');
      if (batch.status === 'needs_review' || batch.status === 'approved') {
        const approval = await authedFetch('/api/incoming/proposals/' + batch.id + '/approve', { selectedProposalIds });
        if (!approval?.approved) throw new Error(approval?.error || 'Approval could not be recorded.');
      }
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
      const message = cause instanceof Error ? cause.message : 'Could not complete this incoming batch.';
      setBatchErrors((current) => ({ ...current, [batch.id]: message }));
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

      <section aria-labelledby="incoming-queue-heading">
        <div className="incoming-page__section-heading">
          <h2 id="incoming-queue-heading">Awaiting your review</h2>
          <span className="incoming-page__count">{batches.length} {batches.length === 1 ? 'batch' : 'batches'}</span>
        </div>
        {loading ? <p className="incoming-page__loading">Loading incoming work…</p> : batches.length ? (
          <div className="incoming-page__list">
            {batches.map((batch) => {
              const proposals = batch.proposals ?? [];
              const selectedIds = selectedByBatch[batch.id] ?? [];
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
                        {item.status !== 'created' && item.status !== 'excluded' ? <label className="incoming-page__proposal-select"><input type="checkbox" checked={selectedIds.includes(item.proposalId)} disabled={!!item.blocked || !!busyId} onChange={(event) => toggleProposal(batch.id, item.proposalId, event.target.checked)} /><span>{item.summary || 'Unlabelled proposal'}</span></label> : <span>{item.summary || 'Unlabelled proposal'}</span>}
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
                  {batchErrors[batch.id] ? <p className="incoming-page__error" role="alert">{batchErrors[batch.id]}</p> : null}
                  <div className="incoming-page__item-footer">
                    <span className="incoming-page__count">{selectedIds.length} selected · {proposals.filter((item) => item.blocked).length} need clarification · Expires {new Date(batch.expires_at).toLocaleDateString()}</span>
                    <button type="button" className="btn btn-steel" disabled={!!busyId || selectedIds.length === 0 || batch.status === 'expired' || batch.status === 'cancelled'} onClick={() => void approveAndCommit(batch)}>
                      {busyId === batch.id ? 'Adding approved work…' : batch.status === 'approved' ? 'Add selected work to Dokkit' : 'Approve & add selected work'}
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
