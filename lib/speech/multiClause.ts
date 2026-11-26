/**
 * Deterministic multi-clause segmentation.
 *
 * Candidate spans are evidence for the semantic composer; they are not tasks
 * and never authorize mutation. Prefer explicit commitment-frame boundaries
 * over splitting every conjunction (which would damage compound objects).
 */

export type ActionClause = {
  raw: string;
  verbs: string[];
  confidence: 'low' | 'medium' | 'high';
};

const ACTION_VERBS =
  /\b(call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|serviced|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b/gi;
const SITUATIONAL_WORK_RE = /\b(?:all\s+(?:day|morning|afternoon|evening)|whole\s+day|on\s+the\s+tools|on\s+tools|on\s+site|on-site|tied\s+up|flat\s+out)\b/i;

function verbsIn(text: string): string[] {
  return [...text.matchAll(ACTION_VERBS)].map((m) =>
    m[0].toLowerCase().replace(/\s+/g, ' ')
  );
}

function beginsWithAction(text: string): boolean {
  const candidate = text.trim().replace(/^(?:and|then|also)\s+/i, '');
  ACTION_VERBS.lastIndex = 0;
  const match = ACTION_VERBS.exec(candidate);
  ACTION_VERBS.lastIndex = 0;
  return match?.index === 0;
}

/**
 * A comma is a clause boundary only when the left side already contains an
 * action and the right side begins a new action. This keeps prefixes such as
 * "At Riverside Apartments job, call Sarah" attached to their action while
 * splitting "Call Ben, email Sarah, invoice James".
 */
function splitCommaActionFrames(text: string): string[] {
  const parts = text.split(/,\s*/);
  if (parts.length < 2) return [text];
  const frames: string[] = [];
  let current = parts[0];
  for (const next of parts.slice(1)) {
    if ((verbsIn(current).length > 0 || SITUATIONAL_WORK_RE.test(current)) && beginsWithAction(next)) {
      frames.push(current.trim());
      current = next;
    } else {
      current += ', ' + next;
    }
  }
  frames.push(current.trim());
  return frames.filter(Boolean);
}

/**
 * Split coordinated independent commitment frames. These boundaries are
 * intentionally linguistic (speaker/commitment reset), not every "and".
 * In particular, "get the car serviced" and "buy cable ties and markers"
 * remain intact.
 */
function splitCommitmentFrames(part: string): string[] {
  // A situational work frame is an act in its own right. If a fresh action
  // follows it through "and", retain both the day anchor and the action.
  const conjunctions = [...part.matchAll(/\s+and\s+/gi)];
  const situationalBoundary = conjunctions.reverse().find((match) => {
    const index = match.index ?? -1;
    if (index < 0 || !SITUATIONAL_WORK_RE.test(part.slice(0, index))) return false;
    return beginsWithAction(part.slice(index + match[0].length));
  });
  if (situationalBoundary) {
    const index = situationalBoundary.index ?? -1;
    return [
      part.slice(0, index).trim(),
      ...splitCommitmentFrames(part.slice(index + situationalBoundary[0].length)),
    ].filter(Boolean);
  }

  // A trailing priority instruction ("don't make that urgent") is a modifier,
  // not negation of the preceding task. Separate it so polarity stays scoped.
  const priorityScoped = part.split(
    /\s*,?\s+but\s+(?=don't\s+make\s+that\s+urgent\b)/i
  ).map((p) => p.trim()).filter(Boolean);

  if (priorityScoped.length > 1) {
    return priorityScoped.flatMap(splitCommitmentFrames);
  }

  const frameBoundary =
    /\s+(?:(?:and|but)\s+)?(?=(?:I\s+(?:(?:also|probably|should|need\s+to|have\s+to|must|have\s+got\s+to|promised|said\s+i['’]d|told)\s+)|(?:also,?\s+)?remind\s+me\s+to\s+))/gi;
  const pieces = part.split(frameBoundary).map((p) => p.trim()).filter(Boolean);

  // "The printer is running out of ink, so order a replacement" contains
  // context followed by an independent imperative. Split only when "so" is
  // immediately followed by an explicit action verb; do not split causal
  // explanations such as "so I can..." or compound objects.
  const withImperativeSo = pieces.flatMap((piece) =>
    piece.split(/\s+so\s+(?=(?:call|email|send|text|message|create|draft|write|prepare|print|buy|purchase|schedule|order|book|submit|clean|check|inspect|finish|complete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|move|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b)/i)
      .map((p) => p.trim())
      .filter(Boolean)
  );

  // Split "remind me to call X and send Y" into separate candidate actions,
  // but do not split compound object lists or service constructions.
  return withImperativeSo.flatMap((piece) => {
    const reminderSplit = piece.split(
      /\s+and\s+(?=(?:send|email|call|text|message|order|buy|book|collect|submit|prepare|write|draft|schedule|print|move|clean|check|inspect|deliver|invoice|chase|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b)/i
    );
    if (
      reminderSplit.length > 1 &&
      /\bremind\s+me\s+to\b/i.test(reminderSplit[0]) &&
      reminderSplit.every((candidate) => verbsIn(candidate).length > 0)
    ) {
      const first = reminderSplit[0]
        .replace(/^\s*also,?\s*/i, '')
        .replace(/\bremind\s+me\s+to\s+/i, '');
      return [first, ...reminderSplit.slice(1)];
    }
    return [piece];
  });
}

/**
 * Prefer sentence / discourse boundaries; only split a coordinated frame
 * when a new speaker commitment cue begins or a reminder carries independent
 * actions. Candidate extraction is deliberately conservative.
 */
export function extractActionClauses(text: string): ActionClause[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const discourseParts = splitCommaActionFrames(trimmed)
    .flatMap((part) => part.split(
      /(?<=[.!?])\s+|\r?\n+|\s+—\s+|\s*,\s*wait,?[\s]+|\s*;\s*(?=(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)\b)|\s+\bOh,?\s+and\b\s+|\s+\bSo\s+(?:let'?s|lets)\b\s+|\s+(?=(?:(?:and\s+)?then|also,?)\s+(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)\b)|\s+(?=(?:before|after)\s+(?:go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending)\b)/i
    ))
    .map((p) => p.trim())
    .filter(Boolean);

  const frames = discourseParts
    .flatMap(splitCommitmentFrames)
    // A standalone "Also," is a discourse connective, never an action clause.
    .filter((frame) => !/^also,?$/i.test(frame.trim()));
  if (frames.length >= 2) {
    return frames.map((raw) => {
      const verbs = verbsIn(raw);
      return {
        raw,
        verbs,
        confidence: verbs.length ? ('medium' as const) : ('low' as const),
      };
    });
  }

  const verbs = verbsIn(trimmed);
  if (verbs.length < 2) {
    return [{ raw: trimmed, verbs, confidence: verbs.length ? 'medium' : 'low' }];
  }

  // Fallback: split on conjunctions only when both sides have independent
  // action evidence, while preserving the whole phrase if that test is weak.
  const parts = trimmed.split(/\b(?:and|also)\b/i).map((p) => p.trim()).filter(Boolean);
  const mapped = parts.map((raw) => {
    const partVerbs = verbsIn(raw);
    return {
      raw,
      verbs: partVerbs,
      confidence: (partVerbs.length ? 'medium' : 'low') as 'low' | 'medium' | 'high',
    };
  });
  return mapped.filter((c) => c.verbs.length).length >= 2
    ? mapped
    : [{ raw: trimmed, verbs, confidence: 'medium' }];
}

export function hasMultiActionCandidate(text: string): boolean {
  return extractActionClauses(text).filter((c) => c.verbs.length > 0).length >= 2;
}
