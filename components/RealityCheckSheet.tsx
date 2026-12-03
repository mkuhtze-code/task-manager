'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Task } from '@/lib/taskTypes';
import { fmtMins } from '@/lib/timeFormat';
import {
  type RealityOutcome,
  type RealityUpdate,
  buildRealityPrefillMaps,
} from '@/lib/realityCapture';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { shouldShowRealityIntro, markRealityIntroSeen } from '@/lib/uxFlags';

type Props = {
  tasks: Task[];
  onClose: () => void;
  onReshape: (updates: RealityUpdate[]) => void | Promise<void>;
  busy?: boolean;
};

const OUTCOMES: { key: RealityOutcome; label: string; description: string }[] = [
  { key: 'done', label: 'Done', description: 'Finished as planned' },
  { key: 'partial', label: 'Partial', description: 'Work remains' },
  { key: 'carried', label: 'Carry', description: 'Move forward' },
  { key: 'skipped', label: 'Skip today', description: 'Leave out of today’s plan' },
];

/** Reality Check is the close-out act: record the day that happened, not a score. */
export function RealityCheckSheet({ tasks, onClose, onReshape, busy }: Props) {
  const dialogRef = useDialogA11y<HTMLElement>(onClose);
  const [showIntro, setShowIntro] = useState(false);
  useEffect(() => {
    if (shouldShowRealityIntro()) {
      setShowIntro(true);
      markRealityIntroSeen();
    }
  }, []);

  const prefill = useMemo(() => buildRealityPrefillMaps(tasks), [tasks]);
  const [outcomes, setOutcomes] = useState<Record<string, RealityOutcome>>(() => prefill.outcomes);
  const [actualMins, setActualMins] = useState<Record<string, number | undefined>>(() => prefill.actualMins);
  const [remainingMins, setRemainingMins] = useState<Record<string, number | undefined>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const outcomeCounts = useMemo(() => ({
    done: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'done').length,
    partial: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'partial').length,
    carried: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'carried').length,
    skipped: tasks.filter((task) => (outcomes[task.id] ?? 'carried') === 'skipped').length,
  }), [tasks, outcomes]);
  const actualTotalMins = tasks.reduce((sum, task) => sum + (actualMins[task.id] ?? (task.logged_mins > 0 ? Math.round(task.logged_mins) : 0)), 0);
  const plannedMins = tasks.reduce((sum, task) => sum + Math.max(0, task.estimate_mins || 0), 0);
  const decidedCount = tasks.filter((task) => touched[task.id] === true).length;
  const invalidActualCount = tasks.filter((task) => {
    const value = actualMins[task.id];
    return value != null && (!Number.isSafeInteger(value) || value <= 0);
  }).length;
  const incompletePartialCount = tasks.filter((task) => {
    const value = remainingMins[task.id];
    return (outcomes[task.id] ?? 'carried') === 'partial' && !(typeof value === 'number' && Number.isSafeInteger(value) && value > 0);
  }).length;
  const suggestedCount = tasks.filter((task) => prefill.outcomes[task.id] === 'done').length;

  function setOutcome(taskId: string, outcome: RealityOutcome) {
    setOutcomes((previous) => ({ ...previous, [taskId]: outcome }));
    setTouched((previous) => ({ ...previous, [taskId]: true }));
  }

  function handleReshape() {
    const updates: RealityUpdate[] = tasks.map((task) => {
      const outcome = outcomes[task.id] ?? 'carried';
      const userActual = actualMins[task.id];
      const logged = task.logged_mins > 0 ? Math.round(task.logged_mins) : null;
      return {
        taskId: task.id,
        outcome,
        actualMins: outcome === 'done' || outcome === 'partial' ? userActual ?? logged ?? null : null,
        remainingMins: outcome === 'partial' ? remainingMins[task.id] ?? null : null,
      };
    });
    void onReshape(updates);
  }

  return (
    <div className="sheet-backdrop day-act-backdrop reality-check-backdrop" onClick={() => { if (!busy) onClose(); }}>
      <section
        ref={dialogRef}
        className="sheet-panel act-sheet reality-check-sheet day-act-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reality-check-title"
        aria-describedby="reality-check-description"
      >
        <header className="day-act-header ins-day-act-header reality-check-header">
          <div className="day-act-heading">
            <span className="day-act-kicker">CLOSE · THE DAY</span>
            <h2 id="reality-check-title">Reality Check</h2>
            <p id="reality-check-description">Planned work beside recorded reality. The plan was a forecast; this is the record of what happened.</p>
          </div>
          <SheetDismiss onDismiss={onClose} label="Close Reality Check" disabled={busy} />
        </header>

        {showIntro ? <p className="day-act-note" role="note">No score. Just useful evidence for the next day.</p> : null}

        <section className="reality-check-ledger reality-check-summary" aria-label="Planned and actual time">
          <div className="reality-check-ledger__heading">
            <span>DAY RECORD</span>
            <strong>{tasks.length ? `${tasks.length} work items` : 'Nothing to reconcile'}</strong>
          </div>
          <div className="reality-check-ledger__metrics">
            <div><span>Planned</span><strong>{fmtMins(plannedMins)}</strong></div>
            <div><span>Recorded time</span><strong>{fmtMins(actualTotalMins)}</strong></div>
            <div><span>Confirmed</span><strong>{decidedCount} / {tasks.length}</strong></div>
          </div>
          <div className="reality-check-ledger__counts" aria-live="polite">
            <span><b>{outcomeCounts.done}</b> done</span>
            <span><b>{outcomeCounts.partial}</b> partial</span>
            <span><b>{outcomeCounts.carried}</b> carry</span>
            <span><b>{outcomeCounts.skipped}</b> skipped</span>
          </div>
        </section>

        {tasks.length === 0 ? (
          <div className="reality-check-empty" role="status">
            <span className="reality-check-empty__mark">—</span>
            <h3>Nothing to close out</h3>
            <p>There is no unfinished work recorded for this day. Your day is already clear.</p>
            <button type="button" className="btn btn-steel" onClick={onClose}>Back to Today</button>
          </div>
        ) : (
          <div className="reality-check-workspace">
            <div className="reality-check-workspace__intro">
              <div><span className="day-act-kicker">PLANNED → ACTUAL</span><h3>Account for the work</h3></div>
              <p>{suggestedCount ? `${suggestedCount} completion${suggestedCount === 1 ? '' : 's'} suggested from recorded time. Confirm or change each one.` : 'Choose what happened for each item. Carry is the safe default.'}</p>
            </div>
            <div className="reality-task-list">
              {tasks.map((task, index) => {
                const outcome = outcomes[task.id] ?? 'carried';
                const sourceLabel = prefill.sourceLabels[task.id];
                const chosenMinutes = actualMins[task.id] ?? (task.logged_mins > 0 ? Math.round(task.logged_mins) : undefined);
                return (
                  <article key={task.id} className="reality-task-row" data-outcome={outcome}>
                    <header className="reality-task-row__header">
                      <span className="reality-task-row__index">{String(index + 1).padStart(2, '0')}</span>
                      <div className="reality-task-row__identity">
                        <h4>{task.text}</h4>
                        <p>{task.job_id ? 'Linked job' : 'Independent work'} <span>·</span> {task.estimate_mins > 0 ? `Planned ${fmtMins(task.estimate_mins)}` : 'No estimate'}</p>
                        {prefill.outcomes[task.id] === 'done' && !touched[task.id] ? <span className="reality-task-row__suggestion">Recorded time suggests Done · confirm this outcome</span> : null}
                      </div>
                      <span className="reality-task-row__planned">{task.logged_mins > 0 ? `Logged ${fmtMins(Math.round(task.logged_mins))}` : 'No time log'}</span>
                    </header>
                    <div className="reality-task-row__decision">
                      <span className="reality-task-row__prompt">What actually happened?</span>
                      <div className="reality-outcome-grid" role="group" aria-label={`Outcome for ${task.text}`}>
                        {OUTCOMES.map(({ key, label, description }) => (
                          <button key={key} type="button" className={outcome === key ? 'reality-outcome is-selected' : 'reality-outcome'} aria-pressed={outcome === key} title={description} disabled={busy} onClick={() => setOutcome(task.id, key)}>
                            <span>{label}</span>
                            <small>{description}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                    {outcome === 'partial' ? (
                      <div className="reality-remaining-block">
                        <label htmlFor={`reality-remaining-${task.id}`}>Estimated work still remaining</label>
                        <div className="reality-remaining-block__control">
                          <input
                            id={`reality-remaining-${task.id}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            aria-invalid={!(typeof remainingMins[task.id] === 'number' && Number.isSafeInteger(remainingMins[task.id]) && remainingMins[task.id]! > 0)}
                            value={remainingMins[task.id] ?? ''}
                            disabled={busy}
                            aria-describedby={`reality-remaining-help-${task.id}`}
                            onChange={(event) => {
                              const value = event.target.value === '' ? undefined : Number(event.target.value);
                              setRemainingMins((previous) => ({ ...previous, [task.id]: value }));
                            }}
                          />
                          <span>minutes</span>
                        </div>
                        <small id={`reality-remaining-help-${task.id}`}>Enter the work you believe is still needed, in whole minutes. Dokkit will not guess this from the original estimate.</small>
                      </div>
                    ) : null}
                    {(outcome === 'done' || outcome === 'partial') ? (
                      <div className="reality-mins-block">
                        <div className="reality-mins-block__heading">
                          <strong>{outcome === 'done' ? 'Time it took' : 'Time spent so far'}</strong>
                          <span>{sourceLabel && chosenMinutes != null ? `${sourceLabel} · ${fmtMins(chosenMinutes)}` : chosenMinutes != null ? fmtMins(chosenMinutes) : 'Choose a time'}</span>
                        </div>
                        <div className="reality-actual-entry">
                          <label htmlFor={`reality-actual-${task.id}`}>Exact time recorded</label>
                          <div className="reality-remaining-block__control">
                            <input
                              id={`reality-actual-${task.id}`}
                              type="number"
                              inputMode="numeric"
                              min={1}
                              step={1}
                              value={actualMins[task.id] ?? ''}
                              aria-invalid={actualMins[task.id] != null && (!Number.isSafeInteger(actualMins[task.id]) || actualMins[task.id]! <= 0)}
                              disabled={busy}
                              onChange={(event) => {
                                const value = event.target.value === '' ? undefined : Number(event.target.value);
                                setActualMins((previous) => ({ ...previous, [task.id]: value }));
                              }}
                            />
                            <span>minutes</span>
                          </div>
                        </div>
                        <div className="reality-mins-options">
                          {(outcome === 'done'
                            ? [
                                { label: 'Less', mins: Math.max(5, Math.round(task.estimate_mins * 0.7)) },
                                { label: 'About right', mins: actualMins[task.id] ?? (task.logged_mins > 0 ? Math.round(task.logged_mins) : task.estimate_mins) },
                                { label: 'Longer', mins: Math.round(task.estimate_mins * 1.4) },
                              ]
                            : [
                                { label: 'A little', mins: Math.max(5, Math.round(task.estimate_mins * 0.3)) },
                                { label: 'About half', mins: Math.max(5, Math.round(task.estimate_mins * 0.5)) },
                                { label: 'Most of it', mins: Math.max(5, Math.round(task.estimate_mins * 0.7)) },
                              ]
                          ).map(({ label, mins }) => (
                            <button key={label + String(mins)} type="button" className={actualMins[task.id] === mins ? 'estimate-suggestion-chip is-selected' : 'move-day-option'} aria-pressed={actualMins[task.id] === mins} disabled={busy} onClick={() => setActualMins((previous) => ({ ...previous, [task.id]: mins }))}>
                              {label} <span>{fmtMins(mins)}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        )}

        <footer className="reality-footer day-act-footer ins-day-act-footer">
          {tasks.length ? <p>{incompletePartialCount > 0 ? `${incompletePartialCount} partial item${incompletePartialCount === 1 ? ' needs' : 's need'} a remaining-time estimate before close-out.` : invalidActualCount > 0 ? `${invalidActualCount} recorded-time value${invalidActualCount === 1 ? ' needs' : 's need'} a positive whole-minute value.` : decidedCount === tasks.length ? 'Every item has an explicit outcome.' : `${tasks.length - decidedCount} item${tasks.length - decidedCount === 1 ? '' : 's'} remain at the safe Carry default unless you choose otherwise.`}</p> : null}
          <button type="button" className="btn btn-steel" disabled={busy || tasks.length === 0 || incompletePartialCount > 0 || invalidActualCount > 0} onClick={handleReshape}>
            <span className="sr-only">Save what happened. </span>{busy ? 'Closing day…' : `Commit close-out · ${tasks.length}`}
          </button>
          <button type="button" className="btn-text" onClick={onClose} disabled={busy}>Return without closing</button>
        </footer>
      </section>
    </div>
  );
}
