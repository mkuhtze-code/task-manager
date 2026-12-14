/**
 * The one next step for a commitment: brief, record, or done.
 *
 * Pure and shared, so the detail page and any review surface read the same
 * rule. The step follows the shape and the clock. It never follows the notes.
 */

export type CommitmentShape = 'meeting' | 'appointment';

export type CommitmentNextStep = {
  label: string;
  /** The target of a link step. Null means the step is the done tap. */
  href: string | null;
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

function isClosed(status: string | null | undefined): boolean {
  return status === 'completed' || status === 'no_show';
}

function isOver(input: {
  status: string | null | undefined;
  startTime: string | null;
  durationMins: number;
  now: Date;
}): boolean {
  if (isClosed(input.status)) return true;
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

  if (isClosed(input.status)) {
    const doneLabel = input.status === 'no_show' ? 'Not attended' : 'Marked done';
    return {
      step: {
        label: appointment ? 'Add a note' : 'Add notes and actions',
        href: '#meeting-observations',
      },
      detail: `${doneLabel}. Notes and actions can still be added.`,
    };
  }

  if (!isOver(input)) {
    return {
      step: { label: 'Open brief', href: '#meeting-brief' },
      detail: 'Time, place and job for this visit.',
    };
  }

  if (appointment) {
    return {
      step: { label: 'Mark done', href: null },
      detail: 'One tap when the visit is over.',
    };
  }

  return {
    step: { label: 'Add notes and actions', href: '#meeting-observations' },
    detail: 'Write what was said, then add actions.',
  };
}
