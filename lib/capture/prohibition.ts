/**
 * Explicit prohibitions ("don't book roofing", "never order …") must never be
 * dropped. Capture keeps them as a conditional constraint card so the words
 * persist honestly and can show on the day read.
 *
 * This module only shapes proposals. It never blocks capture and never writes.
 */
import type { CaptureProposalItem } from './proposal';

const PROHIBITION_RE = /^(?:but\s+|and\s+|also\s+|please\s+)*(?:don'?t|do\s+not|never|must\s+not|should\s+not)\s+(.+?)[.!?]*$/i;
const NOT_A_PROHIBITION_RE = /^(?:forget\s+to\b|worry\b|mind\b|hesitate\b|bother\b|rush\b)/i;
const DATED_PROHIBITION_RE = /\b(?:today|tomorrow|tonight|yesterday|morning|afternoon|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next\s+week|this\s+week|\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})\b/i;
const PROHIBITED_ACTION_RE = /\b(?:book|order|buy|purchase|send|email|text|pay|invoice|quote|schedule|arrange|move|cancel|change|touch|use|take|deliver|pick\s+up|drop\s+off|visit|go|head|drive|start|finish|complete|clean|fix|replace|install|remove|throw\s+out|split|open|close|lock|leave|put|place|approve|sign|submit|file|charge|bill)\b/i;

function stableId(source: string): string {
  let hash = 2166136261;
  const value = `prohibition\u0000${source.toLocaleLowerCase()}`;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `prohibition-${(hash >>> 0).toString(36)}`;
}

function cleanSentence(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
}

/** Find explicit prohibitions in a capture and keep each as a constraint card. */
export function detectProhibitionProposals(rawText: string): CaptureProposalItem[] {
  const sentences = rawText
    .split(/(?<=[.!?…])\s+|\r?\n+|\s*;\s*/)
    .map(cleanSentence)
    .filter(Boolean);
  const out: CaptureProposalItem[] = [];
  for (const sentence of sentences) {
    // A prohibition can be a trailing clause in a sentence; take only the
    // clause that starts with the negation.
    const clauseMatch = sentence.match(/(?:^|[,;]\s*)((?:(?:but|and|also|please)\s+)*(?:don'?t|do\s+not|never|must\s+not|should\s+not)\s+[^,;.!?]+)[.!?]*$/i);
    const clause = cleanSentence(clauseMatch?.[1] ?? sentence);
    const match = clause.match(PROHIBITION_RE);
    if (!match) continue;
    const actionText = cleanSentence(match[1]);
    if (!actionText || NOT_A_PROHIBITION_RE.test(actionText)) continue;
    if (!PROHIBITED_ACTION_RE.test(actionText)) continue;
    // A dated negation ("don't call Sarah tomorrow") is a negated action, kept
    // as explicit ignored evidence by interpretation. A standing prohibition
    // with no date ("don't book roofing") persists as a constraint card.
    if (DATED_PROHIBITION_RE.test(clause)) continue;
    const title = clause.charAt(0).toLocaleUpperCase() + clause.slice(1);
    const trigger = clause.replace(/[.!?]+$/g, '').trim();
    out.push({
      proposalId: stableId(clause),
      operation: 'create',
      summary: title,
      sourceText: sentence,
      info: `Constraint: ${trigger}`,
      surfaceDate: null,
      dueDate: null,
      intendedTime: null,
      timeRole: 'conditional',
      triggerCondition: trigger,
      estimateMins: null,
      jobId: null,
      locationText: null,
      blocked: false,
      blockReason: null,
      selected: true,
      status: 'pending',
      confidence: 0.85,
      reason: 'prohibition',
      legacyFields: {
        kind: 'prohibition',
        prohibition: true,
        constraint: true,
        actionVerb: actionText.split(/\s+/)[0]?.toLocaleLowerCase() ?? null,
        objectText: actionText.replace(/^\S+\s*/, '') || actionText,
        originalClause: sentence,
      },
    } as CaptureProposalItem);
  }
  return out;
}
