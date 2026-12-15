'use client';

import { useMemo } from 'react';
import { fmtMins } from '@/lib/timeFormat';
import { isStarterTask } from '@/lib/starterPack';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import { useDialogA11y } from '@/hooks/useDialogA11y';

/**
 * The one rule for asking the time, shared by Today, Jobs and Travel.
 *
 * Ask only when an estimate exists, the timer recorded nothing, and the work
 * is not starter content. Skip is always allowed, so the rule never blocks a
 * completion.
 */
export function shouldAskCompletionDuration(input: {
  estimateMins?: number | null;
  /** Total timer time in minutes, including a live session. */
  loggedMins?: number | null;
  source?: string | null;
}): boolean {
  if (!(Number(input.estimateMins ?? 0) > 0)) return false;
  if (isStarterTask({ source: input.source ?? null })) return false;
  return !(Number(input.loggedMins ?? 0) >= 1);
}

type Props = {
  taskText: string;
  estimateMins: number;
  /** A real time in minutes, or null to record the completion without one. */
  onChoose: (mins: number | null) => void;
};

/**
 * One question at completion: how long did it take?
 *
 * An untimed completion reaches the learner with zero measured minutes, so it
 * produces no history row and closes no prediction. The answer here is the
 * measurement the plan needs. Skipping is always allowed and changes nothing
 * except that no time is recorded.
 */
export function CompletionDurationPrompt({ taskText, estimateMins, onChoose }: Props) {
  const dialogRef = useDialogA11y<HTMLElement>(() => onChoose(null));

  const options = useMemo(() => {
    const estimate = Math.max(5, Math.round(estimateMins));
    const candidates = [
      { label: 'Less', mins: Math.max(5, Math.round(estimate * 0.6)) },
      { label: 'About right', mins: estimate },
      { label: 'Longer', mins: Math.max(estimate + 5, Math.round(estimate * 1.5)) },
    ];
    const seen = new Set<number>();
    return candidates.filter((option) => {
      if (seen.has(option.mins)) return false;
      seen.add(option.mins);
      return true;
    });
  }, [estimateMins]);

  return (
    <div className="sheet-backdrop day-act-backdrop" onClick={() => onChoose(null)}>
      <section
        ref={dialogRef}
        className="sheet-panel act-sheet day-act-sheet duration-ask-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="duration-ask-title"
        aria-describedby="duration-ask-description"
      >
        <header className="day-act-header ins-day-act-header">
          <div className="day-act-heading">
            <span className="day-act-kicker">RECORD · TIME</span>
            <h2 id="duration-ask-title">How long did that take?</h2>
            <p id="duration-ask-description">Recorded time is what future plans use.</p>
          </div>
          <SheetDismiss onDismiss={() => onChoose(null)} label="Close without a time" />
        </header>

        <div className="duration-ask-body">
          <div className="duration-ask-body__heading">
            <strong>{taskText}</strong>
            <span>{estimateMins > 0 ? `Planned ${fmtMins(estimateMins)}` : 'No estimate'}</span>
          </div>
          <div className="duration-ask-options" role="group" aria-label={`Time ${taskText} took`}>
            {options.map(({ label, mins }) => (
              <button key={label} type="button" onClick={() => onChoose(mins)}>
                {label} <span>{fmtMins(mins)}</span>
              </button>
            ))}
          </div>
        </div>

        <footer className="day-act-footer ins-day-act-footer">
          <p>Skip records the completion without a time.</p>
          <button type="button" className="btn-text" onClick={() => onChoose(null)}>Skip this time</button>
        </footer>
      </section>
    </div>
  );
}
