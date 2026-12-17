/**
 * The one next step for a commitment now comes from the shared commitment
 * plan. Kept as a small wrapper for callers and tests that only need the step.
 */
import {
  buildCommitmentPlan,
  type CommitmentAction,
  type CommitmentPlan,
} from '@/lib/meetings/commitmentDetail';
import type { CommitmentDetails } from '@/lib/meetings/commitmentDetails';

export type { CommitmentAction, CommitmentPlan } from '@/lib/meetings/commitmentDetail';

export type CommitmentNextStep = {
  label: string;
  /** A link target for simple anchors, or null when the page handles the action. */
  href: string | null;
  action: CommitmentAction;
};

export type NextStepInput = {
  kind: string | null | undefined;
  status: string | null | undefined;
  startTime: string | null;
  durationMins: number;
  now: Date;
  details?: CommitmentDetails | null;
  locationText?: string | null;
  lat?: number | null;
  lng?: number | null;
  participantCount?: number;
  briefComplete?: boolean;
};

export function deriveNextStep(input: NextStepInput): {
  step: CommitmentNextStep | null;
  detail: string;
  plan: CommitmentPlan;
} {
  const plan = buildCommitmentPlan(input);
  const action = plan.nextStep.primary;
  return {
    step: action
      ? {
          label: action.label,
          href: action.kind === 'link' ? action.href : null,
          action,
        }
      : null,
    detail: plan.nextStep.detail,
    plan,
  };
}
