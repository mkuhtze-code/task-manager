'use client';

import { useState } from 'react';
import InfoTip from '@/components/InfoTip';

type Candidate = { id: string; label: string; arrival: string; transfer: string; bookingUrl: string };
type Assessment = {
  options: Array<{
    id: string; label: string; availableWindowMins: number | null; estimatedMarginMins: number | null;
    status: string; explanation: string; bookingUrl: string | null;
  }>;
  downstreamCommitment: { title: string; tripDate: string; tripLocalTime: string; timeZone: string } | null;
  counts: Record<string, number>;
  note: string;
};

function tripLocalInputToIso(value: string, timeZone: string): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  let candidate = target;
  try {
    for (let i = 0; i < 5; i += 1) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date(candidate));
      const get = (key: string) => Number(parts.find((part) => part.type === key)?.value ?? NaN);
      const rendered = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
      const delta = target - rendered;
      if (delta === 0) return new Date(candidate).toISOString();
      candidate += delta;
    }
  } catch { return null; }
  return null;
}

const OPTION_STATUS_LABELS: Record<string, string> = {
  feasible: 'Fits', fits: 'Fits', tight: 'Tight timing', conflict: 'Conflict',
  route_unverified: 'Route not verified', unknown: 'Not checked', missed: 'Missed', at_risk: 'At risk',
};

function statusLabel(status: string): string {
  return OPTION_STATUS_LABELS[status] ?? 'Status not checked';
}

export default function TravelRecoveryComparison({
  tripId, disruptionId, timeZone,
}: { tripId: string; disruptionId: string; timeZone: string }) {
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([
    { id: 'option-1', label: 'Alternative 1', arrival: '', transfer: '', bookingUrl: '' },
    { id: 'option-2', label: 'Alternative 2', arrival: '', transfer: '', bookingUrl: '' },
  ]);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function compare() {
    const options = candidates.map((candidate) => ({
      id: candidate.id,
      label: candidate.label.trim(),
      proposedArrivalAt: candidate.arrival ? tripLocalInputToIso(candidate.arrival, timeZone) : null,
      transferEstimateMins: candidate.transfer.trim() ? Number(candidate.transfer) : null,
      bookingUrl: candidate.bookingUrl.trim() || null,
    }));
    if (options.some((option, index) => !option.label || (candidates[index].arrival && !option.proposedArrivalAt))) {
      setError('Each option needs a label and a valid Trip-local arrival time.');
      return;
    }
    setLoading(true); setError('');
    try {
      const response = await fetch(`/api/travel/${encodeURIComponent(tripId)}/recovery`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ disruptionId, options }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error('Recovery options could not be compared.');
      setAssessment(result);
    } catch (cause) {
      console.error('Could not compare recovery options', cause);
      setError('Could not compare these recovery options. Check the times and try again.');
    } finally { setLoading(false); }
  }

  return (
    <div style={{ marginTop: 9 }}>
      <button type="button" className="btn-text" onClick={() => setOpen((value) => !value)}>
        {open ? 'Hide recovery comparison' : 'Compare recovery options'}
      </button>
      {open ? (
        <div style={{ display: 'grid', gap: 9, padding: 10, marginTop: 7, border: '1px solid var(--line)', borderRadius: 9 }}>
          <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            Compare with the next fixed stop <InfoTip label="About recovery options">Add alternative arrival times. Dokkit compares them with the next fixed itinerary commitment. Transfer estimates are user-supplied and remain unverified.</InfoTip>
          </div>
          {candidates.map((candidate, index) => (
            <div key={candidate.id} style={{ display: 'grid', gap: 6, paddingTop: index ? 8 : 0, borderTop: index ? '1px solid var(--line)' : undefined }}>
              <strong style={{ fontSize: 12 }}>Option {index + 1}</strong>
              <label className="field-label">Option label
                <input className="field-input" value={candidate.label} maxLength={200} onChange={(event) => setCandidates((items) => items.map((item) => item.id === candidate.id ? { ...item, label: event.target.value } : item))} />
              </label>
              <label className="field-label">Proposed arrival ({timeZone})
                <input className="field-input" type="datetime-local" value={candidate.arrival} onChange={(event) => setCandidates((items) => items.map((item) => item.id === candidate.id ? { ...item, arrival: event.target.value } : item))} />
              </label>
              <label className="field-label">Estimated transfer minutes (optional)
                <input className="field-input" type="number" min="0" max="1440" step="1" value={candidate.transfer} onChange={(event) => setCandidates((items) => items.map((item) => item.id === candidate.id ? { ...item, transfer: event.target.value } : item))} placeholder="Not verified" />
              </label>
              <label className="field-label">Provider option link (optional)
                <input className="field-input" type="url" value={candidate.bookingUrl} onChange={(event) => setCandidates((items) => items.map((item) => item.id === candidate.id ? { ...item, bookingUrl: event.target.value } : item))} placeholder="https://" />
              </label>
            </div>
          ))}
          {candidates.length < 5 ? <button type="button" className="btn-text" onClick={() => setCandidates((items) => [...items, { id: crypto.randomUUID(), label: `Alternative ${items.length + 1}`, arrival: '', transfer: '', bookingUrl: '' }])}>Add another option</button> : null}
          {error ? <p role="alert" style={{ margin: 0, color: 'var(--danger, #b42318)', fontSize: 12 }}>{error}</p> : null}
          <button type="button" className="btn btn-primary" disabled={loading} onClick={() => void compare()}>{loading ? 'Comparing…' : 'Compare options'}</button>
          {assessment ? (
            <div style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--line)', paddingTop: 9 }}>
              <strong style={{ fontSize: 12 }}>Downstream commitment</strong>
              {assessment.downstreamCommitment ? (
                <div style={{ fontSize: 12 }}>{assessment.downstreamCommitment.title} · {assessment.downstreamCommitment.tripDate} {assessment.downstreamCommitment.tripLocalTime} ({assessment.downstreamCommitment.timeZone})</div>
              ) : <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>No linked commitment · timing unknown</div>}
              {assessment.options.map((option) => (
                <article key={option.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 7 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 12 }}>{option.label}</strong>
                    <span style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--ink-muted)' }}>{statusLabel(option.status)}</span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 3 }}>
                    {option.availableWindowMins === null ? 'Window unknown' : `${option.availableWindowMins} min available`}
                    {option.estimatedMarginMins === null ? '' : ` · ${option.estimatedMarginMins} min after estimate`}
                  </div>
                  <p style={{ fontSize: 11, margin: '5px 0' }}>{option.explanation}</p>
                  {option.bookingUrl ? <a href={option.bookingUrl} target="_blank" rel="noopener noreferrer" className="btn-text">Review provider option</a> : null}
                </article>
              ))}
              <p style={{ fontSize: 10, color: 'var(--ink-muted)', margin: 0 }}>{assessment.note}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
