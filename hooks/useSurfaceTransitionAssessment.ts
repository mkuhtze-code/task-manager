'use client';
import { useEffect, useState } from 'react';
import { authedGet } from '@/lib/authedFetch';
import type { WorkspaceDayTransitionAssessment } from '@/lib/transitions/workspaceDayTransitions';

type Payload = { assessment: WorkspaceDayTransitionAssessment; error?: string };

export function useSurfaceTransitionAssessment(day: string, enabled: boolean) {
  const [assessment, setAssessment] = useState<WorkspaceDayTransitionAssessment | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !day) {
      setAssessment(null); setLoading(false); setError(null); return;
    }
    let active = true;
    setLoading(true); setError(null);
    void authedGet<Payload>('/api/transitions/day?date=' + encodeURIComponent(day))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok || !data?.assessment) {
          setAssessment(null); setError(data?.error || 'Transition context is unavailable.'); return;
        }
        setAssessment(data.assessment);
      })
      .catch(() => {
        if (!active) return;
        setAssessment(null); setError('Transition context is unavailable.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [day, enabled]);
  return { assessment, loading, error };
}
