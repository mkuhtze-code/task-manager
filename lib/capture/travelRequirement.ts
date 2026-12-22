/**
 * Structured travel requirements.
 *
 * A stated journey duration to a named destination ("allow about 40 minutes
 * to get to Ellerslie") is travel work, not an ordinary task. Review keeps a
 * structured destination and duration so Today, Travel and what-next can use
 * it without re-reading the sentence.
 */
import type { CaptureProposalItem } from './proposal';

export type CaptureTravelRequirement = {
  /** Starting place for a multi-stop leg, when the message states it. */
  origin?: string;
  destination: string;
  /** Null when the message gives a stop but no journey length. */
  durationMins: number | null;
  mode: 'drive' | 'travel';
  requiresVisit: true;
  evidence: string;
};

function minutesFrom(amount: number, unit: string): number | null {
  const mins = /^h/i.test(unit) ? amount * 60 : amount;
  return Number.isFinite(mins) && mins > 0 && mins <= 1440 ? Math.round(mins) : null;
}

function cleanDestination(value: string): string {
  return value
    .replace(/\b(?:the|my|our)\s+/i, '')
    .replace(/\s+(?:today|tomorrow|tonight|this\s+\w+|next\s+\w+|this\s+(?:morning|afternoon|evening))\b.*$/i, '')
    .replace(/[.,;:!?]+$/g, '')
    .trim();
}

/** Detect a stated journey duration to a destination in one proposal span. */
export function detectTravelRequirement(source: string): CaptureTravelRequirement | null {
  const text = source.trim();
  if (!text) return null;
  const numeric = text.match(
    /\b(?:allow|allows|takes?|it\s+takes|need|needs|give|budget|about|around|roughly|for)\b[\s\S]{0,24}?\b(?:about|around|roughly)?\s*(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b[\s\S]{0,48}?\b(?:to\s+get\s+to|to\s+drive\s+to|to\s+travel\s+to|to\s+head\s+to|to\s+go\s+to|to\s+reach|drive\s+to|travel\s+to|head\s+to|get\s+to|reach|to)\s+((?:the\s+)?[A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){0,2})/u,
  );
  if (numeric) {
    const durationMins = minutesFrom(Number(numeric[1]), numeric[2]);
    const destination = cleanDestination(numeric[3]);
    if (durationMins && destination) {
      return {
        destination,
        durationMins,
        mode: /\b(?:drive|driving|travel|travelling|traveling|journey|get\s+to)\b/i.test(text) ? 'drive' : 'travel',
        requiresVisit: true,
        evidence: text,
      };
    }
  }
  const worded = text.match(
    /\b(?:allow|allows|takes?|it\s+takes|about|around|roughly)\s+(?:about\s+|around\s+)?(an?|one|half\s+an)\s+hour\b[\s\S]{0,48}?\b(?:to\s+get\s+to|to\s+drive\s+to|to\s+travel\s+to|to\s+head\s+to|to\s+go\s+to|to\s+reach|drive\s+to|travel\s+to|head\s+to|get\s+to|reach|to)\s+((?:the\s+)?[A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){0,2})/iu,
  );
  if (!worded) return null;
  const durationMins = /half/i.test(worded[1]) ? 30 : 60;
  const destination = cleanDestination(worded[2]);
  if (!destination) return null;
  return {
    destination,
    durationMins,
    mode: /\b(?:drive|driving|travel|travelling|traveling|journey|get\s+to)\b/i.test(text) ? 'drive' : 'travel',
    requiresVisit: true,
    evidence: text,
  };
}

/**
 * Turn matching action proposals into structured travel requirements. The
 * original words remain in sourceText and evidence; summary becomes a clear
 * travel leg, not an ordinary action.
 */
export function applyTravelRequirements(
  proposals: CaptureProposalItem[],
): CaptureProposalItem[] {
  return proposals.map((proposal) => {
    if (proposal.blocked || proposal.meetingKind || proposal.waiting) return proposal;
    if (proposal.travelRequirement) return proposal;
    const requirement = detectTravelRequirement(proposal.sourceText ?? proposal.summary);
    if (!requirement) return proposal;
    return {
      ...proposal,
      summary: `Travel to ${requirement.destination}`,
      locationText: proposal.locationText ?? requirement.destination,
      estimateMins: requirement.durationMins,
      timeRole: proposal.timeRole === 'deadline' ? 'event' : proposal.timeRole,
      requiresVisit: true,
      travelRequirement: requirement,
      reason: proposal.reason === 'context_anchor' ? proposal.reason : 'travel_requirement',
      legacyFields: {
        ...(proposal.legacyFields ?? {}),
        kind: 'travel',
        actionVerb: 'travel',
        objectText: requirement.destination,
        travelRequirement: requirement,
        actionConfidence: 'high',
      },
    };
  });
}
