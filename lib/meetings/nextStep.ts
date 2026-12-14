/**
 * The one next step for a commitment: brief, record, or done.
 *
 * Pure and shared, so the detail page and any review surface read the same
 * rule. The step follows the shape and the clock. It never follows the notes.
 */

export type CommitmentShape = 'meeting' | 'appointment';

export type CommitmentNextStep = {
  label: string;
  href: string;
  /** True when the step is the done tap rather than a link. */
  markDone: boolean;
};

const APPOINTMENT_KINDS = new Set([
  'appointment',
  'inspection',
  'booking',
  'event',
  'other',
]);

/** A missing kind reads as a meeting. */
export function commitmentShape(
  kind: string | null | undefined
): CommitmentShape {
  return kind && APPOINTMENT_KINDS.has(kind) ? 'appointment' : 'meeting';
}

export function commitmentIsClosed(
  status: string | null | undefined
): boolean {
  return status === 'completed' || status === 'no_show';
}

export function commitmentIsOver(input: {
  status: string | null | undefined;
  startTime: string | null;
  durationMins: number;
  now: Date;
}): boolean {
  if (commitmentIsClosed(input.status)) return true;
  if (!input.startTime) return false;
  const start = new Date(input.startTime).getTime();
  if (!Number.isFinite(start)) return false;
  const duration = Number.isFinite(input.durationMins)
    ? Math.max(0, input.durationMins)
    : 0;
  return input.now.getTime() >= start + duration * 60000;
}

export function deriveNextStep(input: {
  kind: string | null | undefined;
  status: string | null | undefined;
  startTime: string | null;
  durationMins: number;
  now: Date;
}): { step: CommitmentNextStep; detail: string } {
  const appointment = commitmentShape(input.kind) === 'appointment';
  const closed = commitmentIsClosed(input.status);
  const over = commitmentIsOver(input);
  const doneLabel = input.status === 'no_show' ? 'Not attended' : 'Marked done';

  if (closed) {
    return {
      step: {
        label: appointment ? 'Add a note' : 'Add notes and actions',
        href: '#meeting-observations',
        markDone: false,
      },
      detail: `${doneLabel}. Notes and actions can still be added.`,
    };
  }

  if (!over) {
    return {
      step: { label: 'Open brief', href: '#meeting-brief', markDone: false },
      detail: 'Time, place and job for this visit.',
    };
  }

  if (appointment) {
    return {
      step: {
        label: 'Mark done',
        href: '#meeting-observations',
        markDone: true,
      },
      detail: 'One tap when the visit is over.',
    };
  }

  return {
    step: {
      label: 'Add notes and actions',
      href: '#meeting-observations',
      markDone: false,
    },
    detail: 'Write what was said, then add actions.',
  };
}
