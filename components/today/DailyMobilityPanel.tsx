'use client';

import { useEffect, useState } from 'react';
import { authedFetch, authedGet } from '@/lib/authedFetch';
import './DailyMobilityPanel.css';
import DailyMobilityMap from './DailyMobilityMap';
import InfoTip from '@/components/InfoTip';

type Plan = { status: string; totalDriveMins: number | null; stops: Array<{ stop: { id: string; label: string; lat?: number | null; lng?: number | null; fixedStartAt?: string | null }; arrivalAt: string | null; driveFromPreviousMins: number | null; waitBeforeStartMins: number; slackBeforeFixedStartMins: number | null }>; unlocatedStopIds: string[]; unverifiedLegs: string[]; conflicts: Array<{ stopId: string; lateByMins: number }>; notes: string[] };
type WorkLocation = { preference: 'home' | 'office' | 'flexible'; override: 'home' | 'office' | 'flexible' | null; intended: 'home' | 'office' | 'flexible'; source: 'date_override' | 'weekday_preference'; requiresUserChoice: boolean };
type Payload = {
  assessment?: { home: Plan | null; office: Plan | null; comparison: { travelDifferenceMins: number | null; lowerTravelOption: string | null; homeBased: { feasible: boolean }; officeBased: { feasible: boolean } } | null };
  missingAnchors?: { home: boolean; office: boolean };
  workLocation?: WorkLocation;
  routeAssumptions?: { timeZone: string; departureAt: string; configuredWorkStart: string };
  unresolved?: Array<{ id: string; title: string; reason: string }>;
  pinnedStopIds?: string[];
  routeGeometry?: { home?: { encodedPolyline: string; mapImageDataUrl?: string | null } | null; office?: { encodedPolyline: string; mapImageDataUrl?: string | null } | null };
  error?: string;
};

const PLAN_STATUS_LABELS: Record<string, string> = {
  ready: 'Route ready', tight: 'Tight timing', conflict: 'Conflict', unverifiable: 'Route not verified',
};

function planStatusLabel(status: string): string {
  return PLAN_STATUS_LABELS[status] ?? 'Route status not checked';
}

function PlanSummary({ label, plan, timeZone, geometry, pinnedStopIds, onMove, savingOrder }: {
  label: string; plan: Plan; timeZone: string; geometry?: { encodedPolyline: string; mapImageDataUrl?: string | null } | null;
  pinnedStopIds: string[]; onMove: (id: string, direction: -1 | 1) => void; savingOrder: boolean;
}) {
  const orderableStops = plan.stops.filter((item) => item.arrivalAt && !item.stop.fixedStartAt && /^(task|meeting|job):/.test(item.stop.id));
  return <div className="daily-mobility-mode">
    <div className="daily-mobility-mode-head"><strong>{label}</strong><span>{plan.totalDriveMins == null ? 'Route incomplete' : `${plan.totalDriveMins} min driving`}</span></div>
    <div className="daily-mobility-mode-status">{planStatusLabel(plan.status)}</div>
    <DailyMobilityMap encodedPolyline={geometry?.encodedPolyline} mapImageDataUrl={geometry?.mapImageDataUrl} stops={plan.stops.filter((item) => item.arrivalAt).map((item) => ({ id: item.stop.id, label: item.stop.label, lat: item.stop.lat ?? null, lng: item.stop.lng ?? null }))} label={label} />
    {plan.stops.length > 0 && <ol className="daily-mobility-stop-list">{plan.stops.map((item) => <li key={item.stop.id}>
      <strong>{item.stop.label}{pinnedStopIds.includes(item.stop.id) ? ' · Pinned' : ''}</strong>
      <span>{item.driveFromPreviousMins == null ? 'Travel time unverified' : 'Drive ' + item.driveFromPreviousMins + ' min'}{item.arrivalAt ? ' · Arrive ' + new Intl.DateTimeFormat('en-NZ', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(item.arrivalAt)) : ''}</span>
      {item.waitBeforeStartMins > 0 && <small>Wait {item.waitBeforeStartMins} min</small>}
      {item.slackBeforeFixedStartMins !== null && <small>{item.slackBeforeFixedStartMins < 0 ? 'Late by ' + Math.abs(item.slackBeforeFixedStartMins) + ' min' : item.slackBeforeFixedStartMins + ' min arrival margin'}</small>}
      {orderableStops.some((candidate) => candidate.stop.id === item.stop.id) && <div className="daily-mobility-order-actions">
        <button type="button" aria-label={`Move ${item.stop.label} earlier`} disabled={savingOrder || orderableStops.findIndex((candidate) => candidate.stop.id === item.stop.id) === 0} onClick={() => onMove(item.stop.id, -1)}>↑</button>
        <button type="button" aria-label={`Move ${item.stop.label} later`} disabled={savingOrder || orderableStops.findIndex((candidate) => candidate.stop.id === item.stop.id) === orderableStops.length - 1} onClick={() => onMove(item.stop.id, 1)}>↓</button>
        {savingOrder ? <span role="status" style={{ fontSize: 11 }}>Saving order…</span> : null}
      </div>}
    </li>)}</ol>}
    {plan.notes.length > 0 && <p>{plan.notes.join(' ')}</p>}
  </div>;
}

export default function DailyMobilityPanel({ date, variant = 'panel' }: { date: string; variant?: 'panel' | 'dayTool' }) {
  const dayTool = variant === 'dayTool';
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [savingLocation, setSavingLocation] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [pinnedStopIds, setPinnedStopIds] = useState<string[]>([]);
  useEffect(() => { setPayload(null); setError(''); }, [date]);
  async function assess() {
    setLoading(true); setError('');
    try {
      const result = await authedGet<Payload>(`/api/mobility/day-assessment?date=${encodeURIComponent(date)}&includeMap=1`);
      if (!result.ok) { setError('Daily mobility could not be assessed. Check your connection and try again.'); setPayload(null); }
      else { setPayload(result.data); setPinnedStopIds(result.data.pinnedStopIds || []); }
    } catch { setError('Daily mobility could not be assessed. Check your connection and try again.'); setPayload(null); }
    finally { setLoading(false); }
  }
  const assessment = payload?.assessment;
  async function moveStop(mode: 'home' | 'office', stopId: string, direction: -1 | 1) {
    const plan = payload?.assessment?.[mode];
    if (!plan) return;
    const ids = plan.stops.filter((item) => item.arrivalAt && !item.stop.fixedStartAt && /^(task|meeting|job):/.test(item.stop.id)).map((item) => item.stop.id);
    const index = ids.indexOf(stopId), next = index + direction;
    if (index < 0 || next < 0 || next >= ids.length) return;
    [ids[index], ids[next]] = [ids[next], ids[index]];
    setSavingOrder(true); setError('');
    try {
      const result = await authedFetch('/api/mobility/route-order', { date, stopIds: ids });
      if (!result?.ok) { setError('The route order was not saved. Try again.'); return; }
      setPinnedStopIds(ids); await assess();
    } catch { setError('The route order could not be saved. Check your connection and try again.'); }
    finally { setSavingOrder(false); }
  }
  async function setDailyWorkLocation(workLocation: 'home' | 'office' | 'flexible' | null) {
    setSavingLocation(true); setError('');
    try {
      const result = await authedFetch('/api/mobility/day-assessment', { date, workLocation });
      if (!result?.ok) { setError('The daily work location was not saved. Try again.'); return; }
      await assess();
    } catch { setError('The daily work-location intention could not be saved. Check your connection and try again.'); }
    finally { setSavingLocation(false); }
  }
  const locationLabel = (value?: string | null) => value === 'home' ? 'Home' : value === 'office' ? 'Office' : 'No default';
  return <section className={`daily-mobility-panel${dayTool ? ' daily-mobility-panel--day-tool' : ''}`} aria-label="Daily mobility">
    {dayTool ? (
      <button type="button" className="today-tool-card daily-mobility-row" onClick={assess} disabled={loading}>
        <span className="today-tool-card__icon" aria-hidden="true">⇄</span>
        <span className="today-tool-card__copy"><strong>Daily mobility</strong><small>{loading ? 'Assessing routes…' : 'Compare Home and Office routes'}</small></span>
        <span className="today-tool-card__action">{loading ? 'Working' : error ? 'Retry' : assessment ? 'Refresh' : 'Open'}</span>
      </button>
    ) : (
      <div className="daily-mobility-panel-head">
        <div><span className="daily-mobility-eyebrow">MOVEMENT</span><h2>Daily mobility <InfoTip label="About daily mobility">Compare Home and Office against today’s located visits and fixed commitments. Nothing is moved or rescheduled.</InfoTip></h2></div>
        <button type="button" onClick={assess} disabled={loading}>{loading ? 'Assessing…' : assessment ? 'Refresh routes' : 'Assess routes'}</button>
      </div>
    )}
    {error && <p className="daily-mobility-error">{error}</p>}
    {assessment && <>
      {payload?.workLocation && <div className="daily-mobility-intention">
        <div><span className="daily-mobility-intention-label">WORK LOCATION</span><strong>Intended base: {locationLabel(payload.workLocation.intended)}</strong></div>
        <p>Weekday default: {locationLabel(payload.workLocation.preference)}{payload.workLocation.override ? ' · This date: ' + locationLabel(payload.workLocation.override) : ' · Using weekday default'}</p>
        <div className="daily-mobility-intention-actions">
          <button type="button" onClick={() => void setDailyWorkLocation('home')} disabled={savingLocation || (payload.workLocation?.intended === 'home' && payload.workLocation?.override === 'home')}>Work from Home today</button>
          <button type="button" onClick={() => void setDailyWorkLocation('office')} disabled={savingLocation || (payload.workLocation?.intended === 'office' && payload.workLocation?.override === 'office')}>Work from Office today</button>
          <button type="button" className="quiet" onClick={() => void setDailyWorkLocation(null)} disabled={savingLocation || payload.workLocation.override === null}>Use weekday default</button>
          <button type="button" className="quiet" onClick={() => void setDailyWorkLocation('flexible')} disabled={savingLocation || payload.workLocation.override === 'flexible'}>No default today</button>
          {savingLocation ? <span role="status" style={{ fontSize: 11 }}>Saving work location…</span> : null}
        </div>
      </div>}
      <div className="daily-mobility-modes">
        {assessment.home ? <PlanSummary label="Home" plan={assessment.home} timeZone={payload?.routeAssumptions?.timeZone || 'UTC'} geometry={payload?.routeGeometry?.home} pinnedStopIds={pinnedStopIds} savingOrder={savingOrder} onMove={(id, direction) => void moveStop('home', id, direction)} /> : <p className="daily-mobility-error">Home route unavailable. Add confirmed Home coordinates in Preferences to assess this option.</p>}
        {assessment.office ? <PlanSummary label="Office" plan={assessment.office} timeZone={payload?.routeAssumptions?.timeZone || 'UTC'} geometry={payload?.routeGeometry?.office} pinnedStopIds={pinnedStopIds} savingOrder={savingOrder} onMove={(id, direction) => void moveStop('office', id, direction)} /> : <p className="daily-mobility-error">Office route unavailable. Add confirmed Office coordinates in Preferences to assess this option.</p>}
      </div>
      {assessment.comparison && <p className="daily-mobility-comparison">
        {assessment.comparison.travelDifferenceMins == null ? 'A reliable travel comparison is not available yet.' :
          `${assessment.comparison.travelDifferenceMins} min difference in total driving. ${assessment.comparison.lowerTravelOption === 'equal' ? 'Both routes are equal.' : assessment.comparison.lowerTravelOption === 'home_based' ? 'Home has less driving.' : 'Office has less driving.'}`}
        {' '}Work location remains your decision.
      </p>}
      {payload?.routeAssumptions && <p className="daily-mobility-route-assumption">Departure assumption: {new Intl.DateTimeFormat('en-NZ', { timeZone: payload.routeAssumptions.timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(payload.routeAssumptions.departureAt))} ({payload.routeAssumptions.timeZone}). Estimates use traffic-aware routing where available; they are not confirmed journeys.</p>}
      {payload?.unresolved && payload.unresolved.length > 0 && <details><summary>{payload.unresolved.length} item{payload.unresolved.length === 1 ? '' : 's'} not routable</summary><ul>{payload.unresolved.map((item) => <li key={item.id}><strong>{item.title}</strong> — {item.reason}</li>)}</ul></details>}
    </>}
  </section>;
}
