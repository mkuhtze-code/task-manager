'use client';

import { useState } from 'react';
import { authedGet } from '@/lib/authedFetch';
import './DailyMobilityPanel.css';

type Plan = { status: string; totalDriveMins: number | null; stops: Array<{ stop: { id: string; label: string }; arrivalAt: string | null }>; unlocatedStopIds: string[]; unverifiedLegs: string[]; conflicts: Array<{ stopId: string; lateByMins: number }> };
type Payload = {
  assessment?: { home: Plan; office: Plan; comparison: { travelDifferenceMins: number | null; lowerTravelOption: string | null; homeBased: { feasible: boolean }; officeBased: { feasible: boolean } } };
  unresolved?: Array<{ id: string; title: string; reason: string }>;
  error?: string;
};

function PlanSummary({ label, plan }: { label: string; plan: Plan }) {
  return <div className="daily-mobility-mode">
    <div className="daily-mobility-mode-head"><strong>{label}</strong><span>{plan.totalDriveMins == null ? 'Route incomplete' : `${plan.totalDriveMins} min driving`}</span></div>
    <div className="daily-mobility-mode-status">{plan.status.replace('_', ' ')}</div>
    {plan.stops.length > 0 && <ol>{plan.stops.map((item) => <li key={item.stop.id}>{item.stop.label}</li>)}</ol>}
  </div>;
}

export default function DailyMobilityPanel({ date }: { date: string }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function assess() {
    setLoading(true); setError('');
    try {
      const result = await authedGet<Payload>(`/api/mobility/day-assessment?date=${encodeURIComponent(date)}`);
      if (!result.ok) { setError(result.data.error || 'Daily mobility could not be assessed.'); setPayload(null); }
      else setPayload(result.data);
    } catch { setError('Daily mobility could not be assessed. Check your connection and try again.'); setPayload(null); }
    finally { setLoading(false); }
  }
  const assessment = payload?.assessment;
  return <section className="daily-mobility-panel" aria-label="Daily mobility">
    <div className="daily-mobility-panel-head">
      <div><span className="daily-mobility-eyebrow">MOVEMENT</span><h2>Daily mobility</h2></div>
      <button type="button" onClick={assess} disabled={loading}>{loading ? 'Assessing…' : assessment ? 'Refresh routes' : 'Assess routes'}</button>
    </div>
    {!assessment && !error && <p>Compare Home and Office against today’s located visits and fixed commitments. Nothing is moved or rescheduled.</p>}
    {error && <p className="daily-mobility-error">{error}</p>}
    {assessment && <>
      <div className="daily-mobility-modes">
        <PlanSummary label="Home" plan={assessment.home} />
        <PlanSummary label="Office" plan={assessment.office} />
      </div>
      <p className="daily-mobility-comparison">
        {assessment.comparison.travelDifferenceMins == null
          ? 'A reliable travel comparison is not available yet.'
          : `${assessment.comparison.travelDifferenceMins} min difference in total driving. ${assessment.comparison.lowerTravelOption === 'equal' ? 'Both routes are equal.' : assessment.comparison.lowerTravelOption === 'home_based' ? 'Home has less driving.' : 'Office has less driving.'}`}
        {' '}Work location remains your decision.
      </p>
      {payload?.unresolved && payload.unresolved.length > 0 && <details><summary>{payload.unresolved.length} item{payload.unresolved.length === 1 ? '' : 's'} not routable</summary><ul>{payload.unresolved.map((item) => <li key={item.id}><strong>{item.title}</strong> — {item.reason}</li>)}</ul></details>}
    </>}
  </section>;
}
