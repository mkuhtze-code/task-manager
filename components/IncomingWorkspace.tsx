'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { authedFetch, authedGet } from '@/lib/authedFetch';

type InboundAttachment = {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  extraction_status: 'extracted' | 'unsupported' | 'failed';
  extracted_text?: string;
  url: string | null;
};
type EmailRecord = {
  id: string;
  from_address?: string | null;
  subject?: string | null;
  body_text?: string | null;
  received_at?: string | null;
  status?: string;
  error?: string | null;
  attachments?: InboundAttachment[];
};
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
  legacyFields?: { emailTriage?: { intent?: string; responsibility?: string; explanation?: string } };
};
type ProposalBatch = {
  id: string;
  source: string;
  raw_text: string;
  proposals: ProposalItem[];
  status: 'needs_review' | 'approved' | 'committed' | 'expired' | 'cancelled';
  created_at: string;
  expires_at: string;
  email?: EmailRecord | null;
};

function AttachmentList({ attachments }: { attachments?: InboundAttachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="incoming-page__attachments" aria-label="Email attachments">
      <strong>Attachments · {attachments.length}</strong>
      <ul>
        {attachments.map((attachment) => (
          <li key={attachment.id}>
            {attachment.url ? (
              <a href={attachment.url} target="_blank" rel="noreferrer">{attachment.filename}</a>
            ) : <span>{attachment.filename}</span>}
            <small>{Math.max(1, Math.round(attachment.size_bytes / 1024))} KB · {attachment.extraction_status === 'extracted' ? 'Text extracted' : 'Original retained for review'}</small>
            {attachment.extracted_text ? <p className="incoming-page__attachment-text">{attachment.extracted_text.slice(0, 1200)}{attachment.extracted_text.length > 1200 ? '…' : ''}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function IncomingWorkspace() {
  const [batches, setBatches] = useState<ProposalBatch[]>([]);
  const [informationalEmails, setInformationalEmails] = useState<EmailRecord[]>([]);
  const [selectionByBatch, setSelectionByBatch] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [batchErrors, setBatchErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');

  const loadBatches = useCallback(async () => {
    const result = await authedGet<{
      proposals?: ProposalBatch[];
      informationalEmails?: EmailRecord[];
      error?: string;
    }>('/api/incoming/proposals');
    if (!result.ok) throw new Error(result.data.error || 'Could not load incoming work.');
    setBatches(result.data.proposals ?? []);
    setInformationalEmails(result.data.informationalEmails ?? []);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try { await loadBatches(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load incoming work.'); }
    finally { setLoading(false); }
  }, [loadBatches]);

  useEffect(() => { void refresh(); }, [refresh]);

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
    setBatchErrors((current) => ({ ...current, [batch.id]: '' }));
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
      const message = cause instanceof Error ? cause.message : 'Could not complete this incoming batch.';
      setBatchErrors((current) => ({ ...current, [batch.id]: message }));
      await loadBatches().catch(() => undefined);
    } finally { setBusyId(''); }
  }

  return (
    <section className="incoming-page" aria-labelledby="incoming-title">
      <header className="incoming-page__header">
        <div className="incoming-page__identity">
          <Link href="/" className="incoming-page__back" aria-label="Return to Today"><span aria-hidden="true">←</span><span>Today</span></Link>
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
              const selectedIds = selectedProposalIds(batch);
              const actionable = proposals.filter((item) => selectedIds.includes(item.proposalId));
              return (
                <article className="incoming-page__item" key={batch.id}>
                  <div className="incoming-page__item-top">
                    <span className="incoming-page__source">{batch.source} · {proposals.length} {proposals.length === 1 ? 'proposal' : 'proposals'}</span>
                    <span className="incoming-page__status">{batch.status.replace('_', ' ')}</span>
                  </div>
                  <time dateTime={batch.created_at}>{new Date(batch.created_at).toLocaleString()}</time>
                  {batch.email ? <p className="incoming-page__email-meta">{batch.email.from_address || 'Unknown sender'}{batch.email.subject ? ' · ' + batch.email.subject : ''}</p> : null}
                  <p className="incoming-page__raw">{batch.raw_text}</p>
                  <AttachmentList attachments={batch.email?.attachments} />
                  {batch.email?.error ? <small>Attachment processing note: {batch.email.error}</small> : null}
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
                        {item.legacyFields?.emailTriage ? <small data-email-intent={item.legacyFields.emailTriage.intent}>{item.legacyFields.emailTriage.intent?.replace(/_/g, ' ') || 'Email context'}{item.legacyFields.emailTriage.explanation ? ' · ' + item.legacyFields.emailTriage.explanation : ''}</small> : null}
                        {item.blocked ? <small>{item.blockReason || 'Needs clarification'}</small> : null}
                      </li>
                    ))}
                  </ul>
                  {batchErrors[batch.id] ? <p className="incoming-page__error" role="alert">{batchErrors[batch.id]}</p> : null}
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

      <section aria-labelledby="incoming-information-heading">
        <div className="incoming-page__section-heading">
          <h2 id="incoming-information-heading">Information</h2>
          <span className="incoming-page__count">{informationalEmails.length} {informationalEmails.length === 1 ? 'email' : 'emails'}</span>
        </div>
        {informationalEmails.length ? (
          <div className="incoming-page__list">
            {informationalEmails.map((email) => (
              <article className="incoming-page__item" key={email.id}>
                <div className="incoming-page__item-top">
                  <span className="incoming-page__source">Email · Information only</span>
                  <span className="incoming-page__status">Not converted to work</span>
                </div>
                {email.received_at ? <time dateTime={email.received_at}>{new Date(email.received_at).toLocaleString()}</time> : null}
                <p className="incoming-page__email-meta">{email.from_address || 'Unknown sender'}{email.subject ? ' · ' + email.subject : ''}</p>
                {email.body_text ? <p className="incoming-page__raw">{email.body_text}</p> : <p className="incoming-page__raw">No readable email body was supplied. The sender and subject are retained as message evidence.</p>}
                <AttachmentList attachments={email.attachments} />
                {email.error ? <small>Attachment processing note: {email.error}</small> : null}
              </article>
            ))}
          </div>
        ) : <p className="incoming-page__empty">Non-actionable emails will appear here rather than being discarded.</p>}
      </section>

      {notice ? <p className="incoming-page__notice" role="status">{notice}</p> : null}
      {error ? <p className="incoming-page__error" role="alert">{error}</p> : null}
    </section>
  );
}
