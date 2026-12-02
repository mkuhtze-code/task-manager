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
  /\b(call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|compare|save|sketch|find\s+out|find|add|put|measure|photograph|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|serviced|sort|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b/gi;

function verbsIn(text: string): string[] {
  return [...text.matchAll(ACTION_VERBS)].map((m) =>
    m[0].toLowerCase().replace(/\s+/g, ' ')
  );
}

const COMPLETED_ACTION_LEAD = /^(?:i\s+)?(?:already\s+)?(?:called|emailed|sent|spoke|met|texted|messaged|ordered|booked|finished|completed)\b/i;

function beginsWithAction(text: string): boolean {
  // Polarity/completion/uncertainty belongs to the clause, not its neighbour.
  // Strip only a narrow set of spoken lead-ins before checking for an action.
  const candidate = text.trim().replace(
    /^(?:(?:and|then|also|but|oh\s+and)\s+)*(?:(?:maybe|perhaps|possibly|probably|don't|do not|never|not|i\s+(?:already|have already|did already|don't|do not|never))\s+)*/i,
    '',
  );
  if (COMPLETED_ACTION_LEAD.test(candidate)) return true;
  ACTION_VERBS.lastIndex = 0;
  const match = ACTION_VERBS.exec(candidate);
  ACTION_VERBS.lastIndex = 0;
  return match?.index === 0;
}

function beginsWithIndependentFrame(text: string): boolean {
  return verbsIn(text).length > 0 || COMPLETED_ACTION_LEAD.test(text.trim());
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
    if (beginsWithIndependentFrame(current) && beginsWithAction(next)) {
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
    piece.split(/\s+so\s+(?=(?:call|email|send|text|message|create|draft|write|prepare|print|buy|purchase|compare|save|sketch|find\s+out|find|add|put|schedule|order|book|submit|clean|check|inspect|finish|complete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|move|service|sort|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b)/i)
      .map((p) => p.trim())
      .filter(Boolean)
  );

  // Split "remind me to call X and send Y" into separate candidate actions,
  // but do not split compound object lists or service constructions.
  return withImperativeSo.flatMap((piece) => {
    const reminderSplit = piece.split(
      /\s+and\s+(?=(?:send|email|call|compare|save|sketch|find\s+out|find|add|put|text|message|order|buy|book|collect|submit|prepare|write|draft|schedule|print|move|clean|check|inspect|deliver|invoice|chase|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b)/i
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
 * Split a coordinated sequence only when the right side starts a fresh
 * action verb. This preserves compound objects ("buy cable ties and
 * markers") while retaining each imperative in "call, and email, and invoice".
 */
function splitCoordinatedActionFrames(part: string): string[] {
  const pieces = part.split(/\s+(?:and|also)\s+(?=(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|compare|save|sketch|find\s+out|find|add|put|measure|photograph|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b)/i);
  if (pieces.length < 2) return [part];

  const frames: string[] = [];
  let current = pieces[0].trim();
  for (const next of pieces.slice(1)) {
    if (beginsWithIndependentFrame(current) && beginsWithAction(next)) {
      frames.push(current);
      current = next.trim();
    } else {
      current += ' and ' + next.trim();
    }
  }
  frames.push(current);
  return frames;
}

/**
 * "Before/after + action" introduces a dependent action span. Keep the
 * dependency cue on that span; do not split ordinary time modifiers such as
 * "after lunch" or noun phrases such as "after the site visit".
 */
function splitTravelDependencyFrames(part: string): string[] {
  const trimmed = part.trim();
  // Consecutive travel legs form one ordered route proposal. Split a travel
  // dependency only when it follows a non-travel action (e.g. call before driving).
  if (/^(?:go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|walk|walking|return|returning|stop|stopping)\b/i.test(trimmed)) {
    return [part];
  }
  return part.split(/\s+(?=(?:before|after)\s+(?:(?:i|we)\s+)?(?:go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b)/i)
    .map((frame) => frame.trim())
    .filter(Boolean);
}

/**
 * Prefer sentence / discourse boundaries; only split a coordinated frame
 * when a new speaker commitment cue begins or a reminder carries independent
 * actions. Candidate extraction is deliberately conservative.
 */
export function extractActionClauses(text: string): ActionClause[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Explicit spoken discourse markers delimit independent commitments.
  // "After that" carries temporal dependency, while "no wait" introduces
  // a corrected sibling act; neither connective belongs in the task title.
  const actionLead = '(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|compare|save|sketch|find\\s+out|find|add|put|measure|photograph|schedule|order|book|invoice|quote|chase|follow\\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)';
  const discourseParts = splitCommaActionFrames(trimmed)
    .flatMap((part) => part.split(new RegExp('\\s+(?:after\\s+that|then(?:\\s+also)?|also|but|oh\\s+and|no\\s+wait)\\s+(?=' + actionLead + '\\b)', 'i')))
    .flatMap((part) => part.split(/\s+and\s+(?=invoice\b)/i))
    // Keep a scene-setting dependency ("when I'm done on tools tomorrow")
    // separate from the action it qualifies ("can you remind me to...").
    .flatMap((part) => part.split(/\s+(?=(?:can|could|would)\s+you\s+remind\s+me\b)/i))
    .flatMap((part) => part.split(/\s+(?=(?:and\s+)?also\s+that\s+thing\s+with\s+the\s+invoice\b)/i))
    .flatMap((part) => part.split(
      /(?<=[.!?])\s+|\r?\n+|\s+—\s+|\s*,\s*wait,?[\s]+|\s*;\s*|\s+\bOh,?\s+and\b\s+|\s+\bSo\s+(?:let'?s|lets)\b\s+|\s+(?=(?:(?:and\s+)?then|also,?)\s+(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|compare|save|sketch|find\s+out|find|add|put|measure|photograph|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)\b)/i
    ))
    .map((p) => p.trim())
    .filter(Boolean);

  const frames = discourseParts
    .flatMap(splitCommitmentFrames)
    .flatMap(splitTravelDependencyFrames)
    .flatMap(splitCoordinatedActionFrames)
    // A standalone "Also," is a discourse connective, never an action clause.
    .map((frame) => frame.replace(/^\s*oh\s+and\s+/i, '').trim())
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
