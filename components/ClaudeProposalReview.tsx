'use client';

import { useEffect, useState } from 'react';
import { authedFetch, authedGet } from '@/lib/authedFetch';

type ProposalItem = {
  proposalId: string;
  operation: string;
  summary: string;
  sourceText?: string | null;
  jobName?: string | null;
  surfaceDate?: string | null;
  dueDate?: string | null;
  intendedTime?: string | null;
  timeRole?: string | null;
  jobId?: string | null;
  locationText?: string | null;
  estimateMins?: number | null;
  confidence?: number | null;
  blocked?: boolean;
  blockReason?: string | null;
};

type ProposalRecord = {
  id: string;
  raw_text: string;
  proposals: ProposalItem[];
  status: 'needs_review' | 'approved' | 'committed' | 'expired' | 'cancelled';
  created_at: string;
  expires_at: string;
  approved_at: string | null;
  committed_at: string | null;
  source: string;
};

export function ClaudeProposalReview({ proposalId }: { proposalId: string }) {
  const [record, setRecord] = useState<ProposalRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void authedGet<{ proposal?: ProposalRecord; error?: string }>(
      '/api/integrations/claude/proposals/' + proposalId
    ).then((result) => {
      if (!active) return;
      if (!result.ok || !result.data.proposal) setError(result.data.error || 'Could not load this proposal.');
      else setRecord(result.data.proposal);
      setLoading(false);
    }).catch(() => {
      if (active) { setError('Could not load this proposal.'); setLoading(false); }
    });
    return () => { active = false; };
  }, [proposalId]);

  async function approve() {
    if (!record || record.status !== 'needs_review' || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await authedFetch('/api/integrations/claude/proposals/' + proposalId + '/approve', {});
      if (!result?.approved) {
        setError(result?.error || 'Approval could not be recorded.');
        return;
      }
      setRecord({ ...record, status: 'approved', approved_at: new Date().toISOString() });
    } catch {
      setError('Approval could not be recorded. Reload and check the proposal status.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <section className="claude-review-page"><p>Loading proposal…</p></section>;
  if (!record) return <section className="claude-review-page"><h1>Proposal unavailable</h1><p role="alert">{error || 'This proposal is not available in your workspace.'}</p></section>;

  return (
    <section className="claude-review-page">
      <header className="claude-review-page__header">
        <span>INTEGRATION REVIEW · {record.source.toUpperCase()}</span>
        <h1>Review work proposed for Dokkit</h1>
        <p>Nothing is written until you approve these exact changes. {record.source === 'email' ? 'Incoming email is reviewed and committed by you inside Dokkit.' : 'Claude cannot approve on your behalf.'}</p>
      </header>
      <section className="claude-review-page__source">
        <span>ORIGINAL SOURCE</span>
        <p>{record.raw_text}</p>
      </section>
      <section className="claude-review-page__items" aria-label="Proposed changes">
        {record.proposals.map((item) => (
          <article className="claude-review-page__item" key={item.proposalId} data-blocked={!!item.blocked}>
            <div className="claude-review-page__item-heading">
              <span>{item.operation.toUpperCase()} · {item.timeRole || 'WORK'}</span>
              {item.blocked ? <strong>Needs clarification</strong> : <strong>Proposed</strong>}
            </div>
            <h2>{item.summary}</h2>
            {record.source === 'email' ? <p className="claude-review-page__evidence">From email</p> : null}
            {item.sourceText ? <p className="claude-review-page__evidence">From: {item.sourceText}</p> : null}
            <dl>
              {item.surfaceDate ? <div><dt>Day</dt><dd>{item.surfaceDate}</dd></div> : null}
              {item.dueDate ? <div><dt>Due</dt><dd>{item.dueDate}</dd></div> : null}
              {item.intendedTime ? <div><dt>Intended time</dt><dd>{item.intendedTime}</dd></div> : null}
              {item.locationText ? <div><dt>Place</dt><dd>{item.locationText}</dd></div> : null}
              {item.jobId ? <div><dt>Job</dt><dd>{item.jobName || 'Linked job'}</dd></div> : null}
              {item.estimateMins != null && item.estimateMins > 0 ? <div><dt>Estimate</dt><dd>{item.estimateMins} min</dd></div> : null}
              {item.confidence != null ? <div><dt>Interpreter confidence</dt><dd>{Math.round(item.confidence * 100)}%</dd></div> : null}
            </dl>
            {item.blockReason ? <p className="claude-review-page__warning">{item.blockReason}</p> : null}
          </article>
        ))}
      </section>
      {error ? <p className="claude-review-page__error" role="alert">{error}</p> : null}
      {record.status === 'needs_review' ? (
        <button type="button" className="btn btn-steel claude-review-page__approve" onClick={() => void approve()} disabled={busy || record.proposals.every((item) => item.blocked)}>
          {busy ? 'Recording approval…' : 'Approve these exact changes'}
        </button>
      ) : record.status === 'approved' ? (
        <p className="claude-review-page__state" role="status">{record.source === 'email' ? 'Approved. Return to Incoming to finish adding this work to Dokkit.' : 'Approved. Return to Claude; it can now commit this proposal to your Dokkit ledger.'}</p>
      ) : record.status === 'committed' ? (
        <p className="claude-review-page__state" role="status">Committed to your Dokkit ledger.</p>
      ) : (
        <p className="claude-review-page__state" role="status">This proposal is {record.status} and can no longer be committed.</p>
      )}
      <p className="claude-review-page__expiry">Expires {new Date(record.expires_at).toLocaleString()}</p>
    </section>
  );
}
