/**
 * Quote-then-contract dump — the canonical linked-task scenario.
 *
 * One real-world job: check in with the client about the quote. The contract
 * and the materials order only make sense if the client is happy to proceed.
 * The second act names no new task; it names the outcome of the first one.
 */
import { interpretCapture } from '../interpret';
import { resolveCaptureProposals } from '../resolve';
import type { CaptureInterpretation } from '../proposal';

export const QUOTE_THEN_CONTRACT_TODAY = '2026-12-11';

export const QUOTE_THEN_CONTRACT_DUMP =
  "Check in with the client regarding the quote. If they're happy to proceed, then I need to either issue a contract or order materials.";

/** Interpret the dump against an empty workspace, as a fresh capture would. */
export function interpretQuoteThenContract(
  text: string = QUOTE_THEN_CONTRACT_DUMP,
  todayIso: string = QUOTE_THEN_CONTRACT_TODAY,
): CaptureInterpretation {
  const interpreted = interpretCapture({
    text,
    source: 'text',
    todayIso,
  });
  return {
    ...interpreted,
    proposals: resolveCaptureProposals({
      rawText: text,
      proposals: interpreted.proposals,
      context: { tasks: [], jobs: [], places: [] },
    }),
  };
}
