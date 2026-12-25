'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TravelDocument } from '@/lib/travel/travelDocuments';
import TravelRecoveryComparison from '@/components/travel/TravelRecoveryComparison';

type Disruption = {
  id: string;
  kind: string;
  title: string;
  details: string | null;
  status: string;
  updated_at: string;
  evidence_status: string;
  observed_at: string;
  impact_snapshot: {
    status?: string;
    severity?: string;
    explanation?: string;
    timingShiftMins?: number | null;
    projectedWindowMins?: number | null;
    nextFixedActivityTitle?: string | null;
  };
};

const KINDS = [
  ['delay','Delay'], ['cancellation','Cancellation'], ['schedule_change','Schedule change'],
  ['missed_connection','Missed connection'], ['booking_change','Booking change'],
  ['closure','Closure'], ['weather','Weather'], ['other','Other'],
] as const;

const KIND_LABELS: Record<string, string> = Object.fromEntries(KINDS);
const DISRUPTION_STATUS_LABELS: Record<string, string> = {
  open: 'Open', acknowledged: 'Acknowledged', resolved: 'Resolved', dismissed: 'Dismissed',
};
const EVIDENCE_STATUS_LABELS: Record<string, string> = {
  unverified: 'Not verified', documented: 'Document attached',
  provider_verified: 'Confirmed by provider', disputed: 'Disputed', stale: 'Needs checking',
};
const IMPACT_STATUS_LABELS: Record<string, string> = {
  route_unverified: 'Route not verified', conflict: 'Conflict', tight: 'Tight timing',
  unknown: 'Not checked', feasible: 'Fits', at_risk: 'At risk', missed: 'Missed', on_time: 'On time',
};

function plainLabel(value: string | null | undefined, labels: Record<string, string>, fallback: string): string {
  if (!value) return fallback;
  return labels[value] ?? fallback;
}

function formatObservedAt(value: string, timeZone: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Time not recorded';
  try {
    return new Intl.DateTimeFormat('en-NZ', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(date);
  } catch {
    return 'Time not recorded';
  }
}

function localInputValue(value: string | null | undefined, timeZone: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date);
    const get = (key: string) => parts.find((part) => part.type === key)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
  } catch { return ''; }
}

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

export default function TravelDisruptionPanel({
  tripId, timeZone, records,
}: { tripId: string; timeZone: string; records: TravelDocument[] }) {
  const [items, setItems] = useState<Disruption[]>([]);
  const [loading, setLoading] = useState(true);
  const [reporting, setReporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [recordId, setRecordId] = useState('');
  const [kind, setKind] = useState<string>('delay');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [revisedArrival, setRevisedArrival] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const operationalRecords = useMemo(
    () => records.filter((record) => ['flight','accommodation','ground_transport','reservation','activity'].includes(record.record_kind ?? 'other')),
    [records],
  );
  const selectedRecord = operationalRecords.find((record) => record.id === recordId) ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/travel/${encodeURIComponent(tripId)}/disruptions`);
      const result = await response.json();
      if (!response.ok) throw new Error('Could not load disruption history.');
      setItems(result.disruptions ?? []);
    } catch (cause) {
      console.error('Could not load disruption history', cause);
      setError('Could not load disruption history. Check your connection and try again.');
    } finally { setLoading(false); }
  }, [tripId]);

  useEffect(() => { void load(); }, [load]);

  function startReport() {
    setError(''); setMessage(''); setRecordId(''); setKind('delay'); setTitle(''); setDetails(''); setRevisedArrival('');
    setReporting(true);
  }

  async function updateStatus(item: Disruption, status: 'acknowledged' | 'resolved' | 'dismissed') {
    setUpdatingId(item.id); setError(''); setMessage('Saving…');
    try {
      const response = await fetch(`/api/travel/${encodeURIComponent(tripId)}/disruptions`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ disruptionId: item.id, expectedUpdatedAt: item.updated_at, status, confirmed: true }),
      });
      const result = await response.json();
      if (!response.ok || !result.disruption) throw new Error('Disruption review status could not be updated.');
      setItems((previous) => previous.map((entry) => entry.id === item.id ? result.disruption : entry));
      setMessage(`Disruption marked ${plainLabel(status, DISRUPTION_STATUS_LABELS, 'updated').toLowerCase()}.`);
    } catch (cause) {
      console.error('Could not update disruption status', cause);
      setMessage('');
      setError('Could not update this disruption. Check your connection and try again.');
    } finally { setUpdatingId(null); }
  }

  async function submit() {
    if (!title.trim()) { setError('Add a short description of the disruption.'); return; }
    const revisedEndAt = tripLocalInputToIso(revisedArrival, timeZone);
    if (revisedArrival && !revisedEndAt) {
      setError('That trip-local time is invalid or falls inside a daylight-saving clock change. Choose another time.');
      return;
    }
    setSaving(true); setError(''); setMessage('');
    try {
      const response = await fetch(`/api/travel/${encodeURIComponent(tripId)}/disruptions`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          requestId: crypto.randomUUID(), kind, title: title.trim(), details: details.trim() || null,
          travelDocumentId: selectedRecord?.id ?? null, activityId: selectedRecord?.activity_id ?? null,
          sourceKind: selectedRecord?.storage_path ? 'document' : 'manual', originalStartAt: selectedRecord?.starts_at ?? null,
          originalEndAt: selectedRecord?.ends_at ?? null, revisedEndAt, confirmed: true,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error('Disruption could not be recorded.');
      setItems((previous) => [result.disruption, ...previous.filter((item) => item.id !== result.disruption.id)]);
      setReporting(false);
      setMessage('Disruption recorded. The itinerary has not been changed.');
    } catch (cause) {
      console.error('Could not record disruption', cause);
      setError('Could not record this disruption. Check your connection and try again.');
    } finally { setSaving(false); }
  }

  return (
    <section style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 14, margin: '12px 0 18px', background: 'var(--surface-raised, var(--surface))' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>Trip operations</div>
          <h3 style={{ margin: '3px 0 0', fontSize: 16 }}>Disruptions</h3>
        </div>
        <button type="button" className="btn btn-secondary" onClick={startReport}>Report disruption</button>
      </div>
      {message ? <p role="status" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{message}</p> : null}
      {error ? <p role="alert" style={{ fontSize: 12, color: 'var(--danger, #b42318)' }}>{error}</p> : null}
      {reporting ? (
        <div style={{ display: 'grid', gap: 9, marginTop: 12 }}>
          <label className="field-label">Related booking or document
            <select className="field-input" value={recordId} onChange={(event) => {
              const id = event.target.value; setRecordId(id);
              const selected = operationalRecords.find((record) => record.id === id);
              if (selected) {
                setTitle(selected.title);
                setRevisedArrival(localInputValue(selected.ends_at, timeZone));
              }
            }}>
              <option value="">Not linked to a vault record</option>
              {operationalRecords.map((record) => <option key={record.id} value={record.id}>{record.title}</option>)}
            </select>
          </label>
          <label className="field-label">Disruption type
            <select className="field-input" value={kind} onChange={(event) => setKind(event.target.value)}>
              {KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="field-label">What changed?
            <input className="field-input" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Flight delayed by 90 minutes" />
          </label>
          <label className="field-label">Updated arrival / end time ({timeZone})
            <input className="field-input" type="datetime-local" value={revisedArrival} onChange={(event) => setRevisedArrival(event.target.value)} />
          </label>
          <label className="field-label">Details
            <textarea className="field-input" rows={2} value={details} maxLength={4000} onChange={(event) => setDetails(event.target.value)} placeholder="Source, reference or what you were told" />
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setReporting(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void submit()}>{saving ? 'Recording…' : 'Record disruption'}</button>
          </div>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--ink-muted)' }}>This records user-reported information, not a live provider update. Timing is assessed against linked fixed stops; transfer time remains unverified. Nothing is rescheduled.</p>
        </div>
      ) : null}
      {loading ? <InstrumentLoadingState label="Loading disruption history" variant="panel" rows={2} /> : items.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 0 }}>No disruptions have been recorded for this trip. Use Report disruption above if a delay, closure or change affects it.</p>
      ) : (
        <div style={{ display: 'grid', gap: 9, marginTop: 12 }}>
          {items.map((item) => (
            <article key={item.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 9 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 13 }}>{item.title}</strong>
                <span style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--ink-muted)' }}>{plainLabel(item.impact_snapshot?.status ?? item.status, IMPACT_STATUS_LABELS, 'Status not checked')}</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 3 }}>
                {plainLabel(item.kind, KIND_LABELS, 'Other change')} · {plainLabel(item.evidence_status, EVIDENCE_STATUS_LABELS, 'Not verified')} · {formatObservedAt(item.observed_at, timeZone)} · {plainLabel(item.status, DISRUPTION_STATUS_LABELS, 'Status not set')}
              </div>
              {item.impact_snapshot?.explanation ? <p style={{ fontSize: 12, margin: '6px 0 0' }}>{item.impact_snapshot.explanation}</p> : null}
              {item.impact_snapshot?.nextFixedActivityTitle ? <p style={{ fontSize: 11, margin: '4px 0 0', color: 'var(--ink-muted)' }}>Next fixed stop: {item.impact_snapshot.nextFixedActivityTitle}</p> : null}
              {item.status === 'open' || item.status === 'acknowledged' ? <TravelRecoveryComparison tripId={tripId} disruptionId={item.id} timeZone={timeZone} /> : null}
              {item.status === 'open' || item.status === 'acknowledged' ? (
                <div style={{ display: 'flex', gap: 8, marginTop: 7, flexWrap: 'wrap' }}>
                  {item.status === 'open' ? <button type="button" className="btn-text" disabled={updatingId === item.id} onClick={() => void updateStatus(item, 'acknowledged')}>Acknowledge</button> : null}
                  <button type="button" className="btn-text" disabled={updatingId === item.id} onClick={() => void updateStatus(item, 'resolved')}>Resolve</button>
                  <button type="button" className="btn-text" disabled={updatingId === item.id} onClick={() => void updateStatus(item, 'dismissed')}>Dismiss</button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
