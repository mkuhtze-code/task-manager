'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Task } from '@/lib/taskTypes';
import { fmtMins } from '@/lib/timeFormat';
import {
  type RealityOutcome,
  type RealityUpdate,
  buildRealityPrefillMaps,
} from '@/lib/realityCapture';
import { CloseIcon } from '@/components/icons';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { shouldShowRealityIntro, markRealityIntroSeen } from '@/lib/uxFlags';

type Props = {
  tasks: Task[];
  onClose: () => void;
  onReshape: (updates: RealityUpdate[]) => void | Promise<void>;
  busy?: boolean;
};

const OUTCOMES: { key: RealityOutcome; label: string }[] = [
  { key: 'done', label: 'Done' },
  { key: 'partial', label: 'Partial' },
  { key: 'carried', label: 'Carry' },
  { key: 'skipped', label: 'Skip' },
];

/**
 * Reality Check — confirmation over data entry.
 * Prefills Done + minutes only when Dokkit already has recorded time.
 * Everything else stays Carry. Quiet language; user can change any row.
 */
export function RealityCheckSheet({
  tasks, onClose, onReshape, busy }: Props) {
  const dialogRef = useDialogA11y(onClose);
  const [showIntro, setShowIntro] = useState(false);
  useEffect(() => {
    if (shouldShowRealityIntro()) {
      setShowIntro(true);
      markRealityIntroSeen();
    }
  }, []);

  const prefill = useMemo(() => buildRealityPrefillMaps(tasks), [tasks]);

  const [outcomes, setOutcomes] = useState<Record<string, RealityOutcome>>(
    () => prefill.outcomes
  );
  const [actualMins, setActualMins] = useState<Record<string, number | undefined>>(
    () => prefill.actualMins
  );

  const suggestedCount = useMemo(
    () => tasks.filter((t) => prefill.outcomes[t.id] === 'done').length,
    [tasks, prefill.outcomes]
  );

  const outcomeCounts = useMemo(() => ({
    done: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'done').length,
    partial: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'partial').length,
    carried: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'carried').length,
    skipped: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'skipped').length,
  }), [tasks, outcomes]);

  function setOutcome(taskId: string, outcome: RealityOutcome) {
    setOutcomes((prev) => ({ ...prev, [taskId]: outcome }));
  }

  function handleReshape() {
    const updates: RealityUpdate[] = tasks.map((t) => {
      const outcome = outcomes[t.id] ?? 'carried';
      const userActual = actualMins[t.id];
      const logged = t.logged_mins > 0 ? Math.round(t.logged_mins) : null;
      return {
        taskId: t.id,
        outcome,
        actualMins:
          outcome === 'done' || outcome === 'partial'
            ? userActual ?? logged ?? null
            : null,
        remainingMins:
          outcome === 'partial'
            ? Math.max(5, Math.round(t.estimate_mins / 2))
            : null,
      };
    });
    void onReshape(updates);
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="sheet-panel act-sheet reality-check-sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reality-check-title"
      >
        <div className="task-detail-header">
          <div className="reality-check-heading" id="reality-check-title">
            <span className="reality-check-kicker">CLOSE · THE DAY</span>
            <strong>What actually happened?</strong>
            <span className="reality-check-stage-context">Planned work beside recorded reality</span>
          </div>
          <button className="gear-btn" onClick={onClose} aria-label="Close" type="button">
            <CloseIcon />
          </button>
        </div>

        {showIntro && (
          <p className="ux-once-hint">
            This is how Dokkit learns what actually fits — no ratings needed.
          </p>
        )}
        <p className="settings-help" style={{ margin: '0 0 var(--space-3)' }}>
          {suggestedCount > 0
            ? 'Compare planned work with recorded time. Confirm what is done, still in progress, or no longer happening.'
            : 'Record what happened. Carry is the safe default when the day did not go to plan.'}
        </p>

        {tasks.length === 0 ? (
          <p className="settings-help">Nothing to reconcile for this day.</p>
        ) : (
          <>
          <div className="reality-check-summary" aria-live="polite" aria-label="Reality check totals">
            <span><strong>{tasks.length}</strong> to reconcile</span>
            <span><strong>{outcomeCounts.done}</strong> done</span>
            <span><strong>{outcomeCounts.partial + outcomeCounts.carried}</strong> carried / in progress</span>
            <span><strong>{outcomeCounts.skipped}</strong> skipped</span>
          </div>
          <div className="reality-task-list">
            {tasks.map((task) => {
              const outcome = outcomes[task.id] ?? 'carried';
              const sourceLabel = prefill.sourceLabels[task.id];
              return (
                <div key={task.id} className="reality-task-row">
                  <div className="reality-task-name">{task.text}</div>
                  <div className="reality-task-meta mono">
                    {'Planned ' + fmtMins(task.estimate_mins)}
                    {task.logged_mins > 0 ? ' · Recorded ' + fmtMins(Math.round(task.logged_mins)) : ''}
                    {sourceLabel && outcome === 'done' && actualMins[task.id] != null
                      ? ` · ${sourceLabel.toLowerCase()} (${fmtMins(actualMins[task.id]!)})`
                      : ''}
                  </div>

                  <div className="reality-outcome-grid">
                    {OUTCOMES.map(({ key, label }) => {
                      const selected = outcome === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          className={selected ? 'segmented-btn active' : 'segmented-btn'}
                          style={{ minHeight: 44, minWidth: 44 }}
                          aria-pressed={selected}
                          onClick={() => setOutcome(task.id, key)}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {(outcome === 'done' || outcome === 'partial') && (
                    <div className="reality-mins-block">
                      <div className="settings-help" style={{ marginBottom: 6 }}>
                        {outcome === 'done' ? 'Time taken' : 'Time spent so far'}
                      </div>
                      <div className="reality-mins-options">
                        {(outcome === 'done'
                          ? [
                              {
                                label: 'Less',
                                mins: Math.max(5, Math.round(task.estimate_mins * 0.7)),
                              },
                              {
                                label:
                                  actualMins[task.id] != null
                                    ? fmtMins(actualMins[task.id]!)
                                    : 'About right',
                                mins:
                                  actualMins[task.id] ??
                                  (task.logged_mins > 0
                                    ? Math.round(task.logged_mins)
                                    : task.estimate_mins),
                              },
                              {
                                label: 'Longer',
                                mins: Math.round(task.estimate_mins * 1.4),
                              },
                            ]
                          : [
                              {
                                label: 'Less',
                                mins: Math.max(5, Math.round(task.estimate_mins * 0.3)),
                              },
                              {
                                label: 'Half',
                                mins: Math.max(5, Math.round(task.estimate_mins * 0.5)),
                              },
                              {
                                label: 'More',
                                mins: Math.max(5, Math.round(task.estimate_mins * 0.7)),
                              },
                            ]
                        ).map(({ label, mins }) => {
                          const selected = actualMins[task.id] === mins;
                          return (
                            <button
                              key={label + String(mins)}
                              type="button"
                              className={
                                selected ? 'estimate-suggestion-chip' : 'move-day-option'
                              }
                              onClick={() =>
                                setActualMins((prev) => ({ ...prev, [task.id]: mins }))
                              }
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          </>
        )}

        <div className="reality-footer">
          <button
            type="button"
            className="btn btn-steel"
            style={{ minHeight: 44 }}
            disabled={busy || tasks.length === 0}
            onClick={handleReshape}
          >
            {busy ? 'Updating…' : 'Save what happened'}
          </button>
          <button type="button" className="btn-text" onClick={onClose}>
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
