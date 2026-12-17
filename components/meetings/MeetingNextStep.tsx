'use client';

import { useNow } from '@/hooks/useNow';
import { deriveNextStep } from '@/lib/meetings/nextStep';

/**
 * The sticky next step on the detail page.
 *
 * It stays on screen while the record scrolls underneath, so the one step the
 * shape and the clock call for is always reachable.
 */
export default function MeetingNextStep(props: {
  kind: string | null | undefined;
  status: string | null | undefined;
  startTime: string | null;
  durationMins: number;
  briefComplete?: boolean;
  markingDone?: boolean;
  onMarkDone?: () => void;
}) {
  const now = useNow(30_000);
  const { step, detail } = deriveNextStep({
    kind: props.kind,
    status: props.status,
    startTime: props.startTime,
    durationMins: props.durationMins,
    now,
    briefComplete: props.briefComplete,
  });

  if (!step) return null;

  return (
    <div className="meeting-next-step" role="region" aria-label="Next step">
      <span className="meeting-next-step__label">Next step</span>
      <span className="meeting-next-step__detail">{detail}</span>
      <div className="meeting-next-step__actions">
        {step.href ? (
          <a className="meeting-next-step__primary" href={step.href}>
            {step.label}
          </a>
        ) : (
          <>
            <button
              type="button"
              className="meeting-next-step__primary"
              disabled={props.markingDone}
              onClick={() => props.onMarkDone?.()}
            >
              {props.markingDone ? 'Marking done…' : step.label}
            </button>
            <a className="meeting-next-step__quiet" href="#meeting-observations">
              Add a note
            </a>
          </>
        )}
      </div>
    </div>
  );
}
