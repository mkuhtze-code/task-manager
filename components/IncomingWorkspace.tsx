'use client';

import SharedEmptyState from '@/components/SharedEmptyState';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { authedFetch, authedGet } from '@/lib/authedFetch';
import { supabase } from '@/lib/supabaseClient';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { MagneticButton, RollingLabel, SentState, SkeletonSwap } from '@/lib/ui/motion';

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
  email_title?: string | null;
  email_summary?: string | null;
  email_body?: string | null;
  attachments?: InboundAttachment[];
};
type ProposalItem = {
  proposalId: string;
  status?: string;
  operation?: string;
  summary?: string;
  info?: string | null;
  selected?: boolean;
  blocked?: boolean;
  blockReason?: string | null;
  jobId?: string | null;
  jobName?: string | null;
  surfaceDate?: string | null;
  intendedTime?: string | null;
  dueDate?: string | null;
  timeRole?: string | null;
  locationText?: string | null;
  estimateMins?: number | null;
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
  updated_at?: string;
  email?: EmailRecord | null;
  attachments?: InboundAttachment[];
};
type JobOption = { id: string; name: string };

const SOURCE_LABELS: Record<string, string> = {
  email: 'Email',
  imap: 'Email',
  native: 'Android share or capture',
  shared_record: 'Shared record',
  meeting_voice: 'Meeting voice note',
  claude: 'Claude',
  mcp: 'Claude / MCP',
  api: 'Connected app',
  manual: 'Added by hand',
};
const BATCH_STATUS_LABELS: Record<string, string> = {
  needs_review: 'Needs review',
  approved: 'Approved',
  committed: 'Added to Dokkit',
  partially_committed: 'Partly added',
  expired: 'Expired',
  cancelled: 'Cancelled',
};
const TIME_ROLE_LABELS: Record<string, string> = {
  deadline: 'Deadline',
  fixed: 'Fixed time',
  surface: 'Planned day',
  event: 'On the day',
  act: 'Action',
  reminder: 'Reminder',
  unknown: 'No fixed time',
};
const TRIAGE_LABELS: Record<string, string> = {
  sender_commitment: 'The sender made a commitment',
  completed_update: 'Completed update',
  question: 'Question',
  information: 'Information only',
  unclear: 'Needs review',
};

function plainError(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|\{|\}|<html/i.test(text)) return fallback;
  return text;
}

function enumLabel(value: string | null | undefined, labels: Record<string, string>, fallback: string): string {
  if (!value) return fallback;
  return labels[value] || fallback;
}

function AttachmentList({ attachments }: { attachments?: InboundAttachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="incoming-page__attachments" aria-label="Attachments">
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

function formatReceived(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

function formatDay(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
}

function EmailOverview({ email }: { email: EmailRecord }) {
  const title = email.email_title || email.subject || 'Email';
  const summary = email.email_summary || '';
  const body = email.email_body || email.body_text || '';
  return (
    <div className="incoming-page__email-card">
      <span className="incoming-page__email-kicker">EMAIL IN DOKKIT</span>
      <strong className="incoming-page__email-subject">{title}</strong>
      <small className="incoming-page__email-meta">
        {email.from_address || 'Unknown sender'}
        {email.received_at ? ' · ' + formatReceived(email.received_at) : ''}
      </small>
      <div className="incoming-page__email-about">
        <span>What this email is about</span>
        <p>{summary || 'No readable request was found. The email is kept as information.'}</p>
      </div>
      {body ? (
        <details className="incoming-page__email-full">
          <summary>Show full email</summary>
          <pre>{body}</pre>
        </details>
      ) : null}
      <AttachmentList attachments={email.attachments} />
      {email.error ? <small>An attachment could not be read. The email itself is kept for review.</small> : null}
    </div>
  );
}

function ProposalEditor({
  batch,
  item,
  jobs,
  onSaved,
  onError,
}: {
  batch: ProposalBatch;
  item: ProposalItem;
  jobs: JobOption[];
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState(item.summary || '');
  const [info, setInfo] = useState(item.info || '');
  const dayValue = item.timeRole === 'deadline' ? (item.dueDate ?? '') : (item.surfaceDate ?? item.dueDate ?? '');
  const [day, setDay] = useState(dayValue);
  const [time, setTime] = useState(item.intendedTime ?? '');
  const [jobId, setJobId] = useState(item.jobId ?? '');
  const [place, setPlace] = useState(item.locationText ?? '');
  const [mins, setMins] = useState(item.estimateMins == null ? '' : String(item.estimateMins));

  useEffect(() => {
    if (!open) {
      setSummary(item.summary || '');
      setInfo(item.info || '');
      setDay(item.timeRole === 'deadline' ? (item.dueDate ?? '') : (item.surfaceDate ?? item.dueDate ?? ''));
      setTime(item.intendedTime ?? '');
      setJobId(item.jobId ?? '');
      setPlace(item.locationText ?? '');
      setMins(item.estimateMins == null ? '' : String(item.estimateMins));
    }
  }, [item, open]);

  const readOnly = item.status === 'created' || item.status === 'excluded' || !!item.blocked;

  async function save() {
    if (saving || !batch.updated_at) return;
    if (!summary.trim()) {
      onError('Task title cannot be empty.');
      return;
    }
    setSaving(true);
    onError('');
    const changes = {
      summary: summary.trim(),
      info,
      surfaceDate: item.timeRole === 'deadline' ? item.surfaceDate ?? null : (day || null),
      dueDate: item.timeRole === 'deadline' ? (day || null) : null,
      intendedTime: time || null,
      jobId: jobId || null,
      locationText: place.trim() || null,
      estimateMins: mins === '' ? null : Math.max(0, Math.min(1440, Number(mins))),
    };
    try {
      const result = await authedFetch('/api/incoming/proposals/' + batch.id + '/revise', {
        proposalId: item.proposalId,
        expectedUpdatedAt: batch.updated_at,
        changes,
      });
      if (!result?.revised) throw new Error(plainError(result?.error, 'Could not save this capture edit. Try again.'));
      setOpen(false);
      await onSaved();
    } catch (cause) {
      onError(plainError(cause instanceof Error ? cause.message : '', 'Could not save this capture edit. Try again.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="incoming-page__capture-edit">
      {!readOnly ? (
        <button type="button" className="btn btn-secondary incoming-page__edit-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? 'Close editor' : 'Edit capture'}
        </button>
      ) : null}
      {open && !readOnly ? (
        <div className="incoming-page__edit-form" aria-label={`Edit capture ${item.summary || 'proposal'}`}>
          <label>
            <span>Title</span>
            <input aria-label="Capture title" value={summary} onChange={(event) => setSummary(event.target.value)} />
          </label>
          <label>
            <span>Notes / Info</span>
            <textarea aria-label="Capture notes" rows={3} value={info} onChange={(event) => setInfo(event.target.value)} placeholder="What this task needs to remember…" />
          </label>
          <div className="incoming-page__edit-grid">
            <label>
              <span>Day</span>
              <input type="date" aria-label="Capture day" value={day} onChange={(event) => setDay(event.target.value)} />
            </label>
            <label>
              <span>Time</span>
              <input type="time" aria-label="Capture time" value={time} onChange={(event) => setTime(event.target.value)} />
            </label>
            <label>
              <span>Minutes</span>
              <input type="number" min="0" max="1440" aria-label="Capture minutes" value={mins} onChange={(event) => setMins(event.target.value)} placeholder="Unknown" />
            </label>
            <label>
              <span>Job</span>
              <select aria-label="Capture job" value={jobId} onChange={(event) => setJobId(event.target.value)}>
                <option value="">No job link</option>
                {item.jobId && !jobs.some((job) => job.id === item.jobId) ? <option value={item.jobId}>{item.jobName || 'Linked job'}</option> : null}
                {jobs.map((job) => <option key={job.id} value={job.id}>{job.name}</option>)}
              </select>
            </label>
            <label className="incoming-page__edit-wide">
              <span>Place</span>
              <input aria-label="Capture place" value={place} onChange={(event) => setPlace(event.target.value)} placeholder="No place set" />
            </label>
          </div>
          <div className="incoming-page__edit-actions">
            <MagneticButton type="button" className="btn btn-steel" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</MagneticButton>
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function IncomingWorkspace() {
  const [batches, setBatches] = useState<ProposalBatch[]>([]);
  const [informationalEmails, setInformationalEmails] = useState<EmailRecord[]>([]);
  const [jobs, setJobs] = useState<JobOption[]>([]);
  const [selectionByBatch, setSelectionByBatch] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [sentBatchId, setSentBatchId] = useState('');
  const [error, setError] = useState('');
  const [batchErrors, setBatchErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');

  const loadBatches = useCallback(async () => {
    const result = await authedGet<{
      proposals?: ProposalBatch[];
      informationalEmails?: EmailRecord[];
      error?: string;
    }>('/api/incoming/proposals');
    if (!result.ok) throw new Error(plainError(result.data.error, 'Could not load incoming work. Refresh and try again.'));
    setBatches(result.data.proposals ?? []);
    setInformationalEmails(result.data.informationalEmails ?? []);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try { await loadBatches(); }
    catch (cause) { setError(plainError(cause instanceof Error ? cause.message : '', 'Could not load incoming work. Refresh and try again.')); }
    finally { setLoading(false); }
  }, [loadBatches]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    let active = true;
    void supabase.from('jobs').select('id,name').order('name').then(({ data }) => {
      if (active && Array.isArray(data)) setJobs(data as JobOption[]);
    });
    return () => { active = false; };
  }, []);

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
    setBusyId(batch.id); setSentBatchId(''); setError(''); setNotice('');
    setBatchErrors((current) => ({ ...current, [batch.id]: '' }));
    try {
      const approval = await authedFetch('/api/incoming/proposals/' + batch.id + '/approve', { selectedProposalIds: selectedIds });
      if (!approval?.approved) throw new Error(plainError(approval?.error, 'Approval could not be recorded. Try again.'));
      const result = await authedFetch('/api/incoming/proposals/' + batch.id + '/commit', { confirmed: true });
      if (result?.status === 'committed') {
        setNotice('Approved work has been added to Dokkit.');
      } else if (result?.status === 'partially_committed') {
        setNotice(result.committed > 0 ? 'Some work was added. The remaining items still need review or can be deselected.' : 'Nothing was added. The selected proposals need clarification; deselect any you do not want to add.');
      } else {
        throw new Error(plainError(result?.error, 'The approved work could not be added. Check the items and try again.'));
      }
      setSentBatchId(batch.id);
      await new Promise((resolve) => window.setTimeout(resolve, 550));
      await loadBatches();
      window.setTimeout(() => setSentBatchId((current) => current === batch.id ? '' : current), 900);
    } catch (cause) {
      const message = plainError(cause instanceof Error ? cause.message : '', 'Could not add this incoming work. Try again.');
      setBatchErrors((current) => ({ ...current, [batch.id]: message }));
      await loadBatches().catch(() => undefined);
    } finally {
      setBusyId('');
    }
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
        <SkeletonSwap loading={loading} label="Loading incoming work" skeleton={<InstrumentLoadingState label="Loading incoming work" variant="cards" rows={2} />}>
        {batches.length ? (
          <div className="incoming-page__list">
            {batches.map((batch) => {
              const proposals = batch.proposals ?? [];
              const selectedIds = selectedProposalIds(batch);
              const actionable = proposals.filter((item) => selectedIds.includes(item.proposalId));
              return (
                <article className="incoming-page__item motion-lift-tilt" key={batch.id}>
                  <div className="incoming-page__item-top">
                    <span className="incoming-page__source">{enumLabel(batch.source, SOURCE_LABELS, 'Connected tool')} · {proposals.length} {proposals.length === 1 ? 'proposal' : 'proposals'}</span>
                    <span className="incoming-page__status">{enumLabel(batch.status, BATCH_STATUS_LABELS, 'Needs review')}</span>
                  </div>
                  {formatReceived(batch.created_at) ? <time dateTime={batch.created_at}>{formatReceived(batch.created_at)}</time> : null}
                  {batch.email ? <EmailOverview email={batch.email} /> : (
                    <>
                      <p className="incoming-page__raw">{batch.raw_text}</p>
                      {batch.attachments?.length ? <AttachmentList attachments={batch.attachments} /> : null}
                    </>
                  )}
                  <ul className="incoming-page__proposals">
                    {proposals.map((item) => (
                      <li key={item.proposalId} data-blocked={item.blocked ? 'true' : 'false'}>
                        <label className="incoming-page__proposal-select">
                          <input
                            type="checkbox"
                            className="motion-checkbox"
                            checked={selectedIds.includes(item.proposalId)}
                            disabled={!!busyId || item.status === 'created' || item.status === 'excluded' || !!item.blocked}
                            onChange={(event) => toggleProposal(batch, item.proposalId, event.target.checked)}
                            aria-label={`Include ${item.summary || 'proposal'} in Dokkit`}
                          />
                          <span>{item.summary || 'Proposal without a title'}</span>
                        </label>
                        {item.jobName ? <small>{item.jobName}</small> : null}
                        {item.surfaceDate ? <small>{item.surfaceDate}</small> : null}
                        {item.dueDate ? <small>Due {item.dueDate}</small> : null}
                        {item.intendedTime ? <small>{item.intendedTime}</small> : null}
                        {item.timeRole && item.timeRole !== 'unknown' ? <small>{enumLabel(item.timeRole, TIME_ROLE_LABELS, 'Timing set')}</small> : null}
                        {item.locationText ? <small>{item.locationText}</small> : null}
                        {item.info ? <p className="incoming-page__proposal-info"><strong>Notes / Info</strong>{item.info}</p> : null}
                        {item.legacyFields?.emailTriage ? <small data-email-intent={item.legacyFields.emailTriage.intent}>{enumLabel(item.legacyFields.emailTriage.intent, TRIAGE_LABELS, 'Email context')}{item.legacyFields.emailTriage.explanation ? ' · ' + item.legacyFields.emailTriage.explanation : ''}</small> : null}
                        {item.blocked ? <small>{item.blockReason || 'Needs clarification'}</small> : null}
                        <ProposalEditor
                          batch={batch}
                          item={item}
                          jobs={jobs}
                          onSaved={async () => {
                            setNotice('Saved. Review the edited capture before adding it.');
                            await loadBatches();
                          }}
                          onError={(message) => setBatchErrors((current) => ({ ...current, [batch.id]: message }))}
                        />
                      </li>
                    ))}
                  </ul>
                  {batchErrors[batch.id] ? <p className="incoming-page__error" role="alert">{batchErrors[batch.id]}</p> : null}
                  <div className="incoming-page__item-footer">
                    <span className="incoming-page__count">{actionable.length} selected · {proposals.filter((item) => item.blocked && item.selected !== false).length} need clarification · {formatDay(batch.expires_at) ? `Expires ${formatDay(batch.expires_at)}` : 'No expiry date'}</span>
                    <button type="button" className="btn btn-steel" disabled={!!busyId || sentBatchId === batch.id || selectedIds.length === 0 || batch.status === 'expired' || batch.status === 'cancelled'} onClick={() => void approveAndCommit(batch)}>
                      {busyId === batch.id ? 'Adding approved work…' : sentBatchId === batch.id ? <SentState label="Sent" /> : <RollingLabel label={batch.status === 'approved' ? 'Add approved work to Dokkit' : 'Approve & add to Dokkit'} />}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <SharedEmptyState
            className="incoming-page__empty"
            title="No work awaiting review."
            description="New actionable proposals will appear here. Information-only emails are kept in the section below."
            action={<button type="button" className="btn btn-steel" onClick={() => void loadBatches()}>Refresh</button>}
          />
        )}
        </SkeletonSwap>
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
                {email.received_at ? <time dateTime={email.received_at}>{formatReceived(email.received_at)}</time> : null}
                {email.body_text ? <EmailOverview email={email} /> : (
                  <>
                    <p className="incoming-page__email-meta">{email.from_address || 'Unknown sender'}{email.subject ? ' · ' + email.subject : ''}</p>
                    <p className="incoming-page__raw">No readable email body was supplied. The sender and subject are retained as message evidence.</p>
                  </>
                )}
                {!email.body_text && email.error ? <small>An attachment could not be read. The email itself is kept for review.</small> : null}
              </article>
            ))}
          </div>
        ) : <p className="incoming-page__empty">No information-only emails yet. Forward or send email to your Dokkit address from Connections, and it will appear here.</p>}
      </section>

      {notice ? <p className="incoming-page__notice" role="status">{notice}</p> : null}
      {error ? <p className="incoming-page__error" role="alert">{error}</p> : null}
    </section>
  );
}
