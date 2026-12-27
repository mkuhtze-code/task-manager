/**
 * One act list for one capture message.
 *
 * The existing interpreters may recognise the same words through more than
 * one path. This pass gives each act one owner, adds the missing act kind and
 * local order links, and keeps uncovered words as a note on the nearest act.
 * It never asks a question and never invents a date, place or person.
 */
import type { CaptureProposalItem } from './proposal';
import type { CaptureTravelRequirement } from './travelRequirement';

export type CaptureActKind = 'task' | 'meeting' | 'trip_stop' | 'wait';

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function key(value: string | null | undefined): string {
  return clean(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value: string): string[] {
  return key(value).split(' ').filter((token) => token.length >= 3);
}

function appendNote(proposal: CaptureProposalItem, note: string): CaptureProposalItem {
  const next = clean(note);
  if (!next) return proposal;
  const existing = clean(proposal.info ?? '');
  if (existing.includes(next)) return proposal;
  return { ...proposal, info: existing ? `${existing} ${next}` : next };
}

function tripStopFields(source: string, rawText?: string): { origin: string; destination: string } | null {
  // The action splitter can cut "pick up ... from X" before "before heading
  // to Y". Read the full sentence around the act so its second place survives.
  let contextText = source;
  if (rawText) {
    const at = rawText.toLocaleLowerCase().indexOf(source.toLocaleLowerCase());
    if (at >= 0) {
      const start = Math.max(rawText.lastIndexOf('.', at), rawText.lastIndexOf('!', at), rawText.lastIndexOf('?', at), rawText.lastIndexOf('\n', at)) + 1;
      const endCandidates = [rawText.indexOf('.', at + source.length), rawText.indexOf('!', at + source.length), rawText.indexOf('?', at + source.length), rawText.indexOf('\n', at + source.length)].filter((value) => value >= 0);
      const end = endCandidates.length ? Math.min(...endCandidates) + 1 : rawText.length;
      contextText = rawText.slice(start, end).trim();
    }
  }
  const match = contextText.match(
    /\b(?:pick\s*up|collect|fetch|grab|drop\s*off|stop)\b[\s\S]{0,160}?\bfrom\s+(?:the\s+)?([^,.;!?]+?)\s+(?:before|then|after)\s+(?:heading|going|driving|travelling|traveling|getting|coming)\s+(?:to|towards)\s+(?:the\s+)?([^,.;!?]+)/i,
  );
  if (!match) return null;
  const origin = clean(match[1]).replace(/\b(?:the|my|our)\b/gi, '').replace(/\s+/g, ' ').trim();
  const destination = clean(match[2]).replace(/\b(?:the|my|our)\b/gi, '').replace(/\s+/g, ' ').trim();
  if (!origin || !destination) return null;
  return { origin, destination };
}

function bareMovementDestination(source: string): string | null {
  const match = source.trim().match(
    /^(?:actually,?\s*)?(?:before\s+(?:i|we)\s+)?(?:go|head|drive|travel|get|walk|ride|fly)\s+(?:to|towards)\s+(?:the\s+)?([A-Za-z][\p{L}'’-]*(?:\s+[A-Za-z][\p{L}'’-]*){0,3})/iu,
  );
  if (!match) return null;
  const destination = clean(match[1])
    .replace(/\b(?:today|tomorrow|tonight|first|next|this|on|at|by)\b.*$/i, '')
    .trim();
  if (!destination || /^(?:it|that|this|there|home|work)$/i.test(destination)) return destination === 'home' || destination === 'work' ? destination : null;
  return destination;
}

/** Give a proposal its structured kind and fill only fields its words support. */
export function enrichCaptureAct(proposal: CaptureProposalItem, rawText?: string): CaptureProposalItem {
  const source = proposal.sourceText ?? proposal.summary;
  let next: CaptureProposalItem = { ...proposal };

  if (next.waiting) {
    return { ...next, actKind: 'wait' };
  }
  if (next.meetingKind) {
    // A call is a commitment just like a meeting: keep its stated day (or
    // null when it has none) so Today and Meetings share one placed record.
    const date = next.surfaceDate ?? next.dueDate ?? null;
    const isCall = next.meetingKind === 'call';
    return {
      ...next,
      actKind: 'meeting',
      surfaceDate: date,
      timeRole: isCall ? next.timeRole : next.timeRole === 'act' ? 'event' : next.timeRole,
    };
  }
  if (next.travelRequirement) {
    return { ...next, actKind: 'trip_stop' };
  }

  const pickup = tripStopFields(source, rawText);
  if (pickup) {
    const requirement: CaptureTravelRequirement = {
      origin: pickup.origin,
      destination: pickup.destination,
      durationMins: null,
      mode: 'drive',
      requiresVisit: true,
      evidence: source,
    };
    return {
      ...next,
      actKind: 'trip_stop',
      requiresVisit: true,
      travelRequirement: requirement,
      legacyFields: {
        ...(next.legacyFields ?? {}),
        kind: 'trip_stop',
        tripStop: pickup,
        travelRequirement: requirement,
      },
    };
  }

  const movement = bareMovementDestination(source);
  if (movement) {
    const requirement: CaptureTravelRequirement = {
      destination: movement,
      durationMins: null,
      mode: /\b(?:drive|travel|get|head|go)\b/i.test(source) ? 'drive' : 'travel',
      requiresVisit: true,
      evidence: source,
    };
    return {
      ...next,
      actKind: 'trip_stop',
      locationText: next.locationText ?? movement,
      requiresVisit: true,
      travelRequirement: requirement,
      legacyFields: {
        ...(next.legacyFields ?? {}),
        kind: 'trip_stop',
        travelRequirement: requirement,
      },
    };
  }

  return { ...next, actKind: 'task' };
}

function duplicateKey(proposal: CaptureProposalItem): string {
  const travel = proposal.travelRequirement;
  return [
    proposal.actKind ?? 'task',
    key(proposal.summary),
    key(proposal.meetingPerson),
    key(proposal.meetingAbout),
    proposal.surfaceDate ?? '',
    proposal.dueDate ?? '',
    proposal.intendedTime ?? '',
    proposal.jobId ?? '',
    key(travel?.origin),
    key(travel?.destination),
  ].join('|');
}

function mergeDuplicate(first: CaptureProposalItem, duplicate: CaptureProposalItem): CaptureProposalItem {
  let merged = first;
  if (!merged.jobId && duplicate.jobId) merged = { ...merged, jobId: duplicate.jobId };
  if (!merged.locationText && duplicate.locationText) merged = { ...merged, locationText: duplicate.locationText };
  if (merged.estimateMins == null && duplicate.estimateMins != null) merged = { ...merged, estimateMins: duplicate.estimateMins };
  if (duplicate.info) merged = appendNote(merged, duplicate.info);
  return merged;
}

function sourceIndex(rawText: string, proposal: CaptureProposalItem): number {
  const source = proposal.sourceText?.trim();
  if (!source) return Number.MAX_SAFE_INTEGER;
  const index = rawText.toLocaleLowerCase().indexOf(source.toLocaleLowerCase());
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

function linkDependencies(proposals: CaptureProposalItem[], rawText: string): CaptureProposalItem[] {
  const next = proposals.map((proposal) => ({ ...proposal }));
  const ordered = next
    .map((proposal, index) => ({ proposal, index, at: sourceIndex(rawText, proposal) }))
    .sort((left, right) => left.at - right.at || left.index - right.index);

  for (let position = 0; position < ordered.length; position += 1) {
    const current = ordered[position].proposal;
    const source = current.sourceText ?? '';
    const previous = position > 0 ? ordered[position - 1].proposal : null;

    if (previous && /^(?:actually,?\s*)?before\b/i.test(source.trim()) && !current.dependsOnProposalId) {
      ordered[position].proposal = {
        ...current,
        dependsOnProposalId: previous.proposalId,
      };
      next[ordered[position].index] = ordered[position].proposal;
      continue;
    }

    if (previous && /\bafter\s+(?:that|this|the\s+meeting|the\s+call)\b/i.test(source) && !current.dependsOnProposalId) {
      ordered[position].proposal = { ...current, dependsOnProposalId: previous.proposalId };
      next[ordered[position].index] = ordered[position].proposal;
      continue;
    }

    if (previous && /\bthen\b/i.test(source) && !current.dependsOnProposalId && current.actKind !== 'wait') {
      ordered[position].proposal = { ...current, dependsOnProposalId: previous.proposalId };
      next[ordered[position].index] = ordered[position].proposal;
    }
  }

  // "A before B" where A and B are separate proposals: B waits for A.
  for (const { proposal: current } of ordered) {
    const source = current.sourceText ?? '';
    const before = source.match(/\bbefore\s+((?:i|we)\s+)?(.+)$/i);
    if (!before || /^before\b/i.test(source.trim())) continue;
    const targetTokens = tokens(before[2]);
    if (!targetTokens.length) continue;
    const target = ordered.find((candidate) =>
      candidate.proposal.proposalId !== current.proposalId &&
      candidate.at > sourceIndex(rawText, current) &&
      tokens(`${candidate.proposal.summary} ${candidate.proposal.sourceText ?? ''}`)
        .some((token) => targetTokens.includes(token)),
    );
    if (!target || target.proposal.dependsOnProposalId) continue;
    next[target.index] = { ...target.proposal, dependsOnProposalId: current.proposalId };
  }

  return next;
}

function keptNoteProposals(proposals: CaptureProposalItem[], rawText: string): CaptureProposalItem[] {
  if (!proposals.length) return proposals;
  const sentences = rawText
    .split(/(?<=[.!?…])\s+|\r?\n+|\s*;\s*/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  if (sentences.length < 2) return proposals;

  const next = [...proposals];
  for (const sentence of sentences) {
    const sentenceTokens = tokens(sentence);
    if (!sentenceTokens.length) continue;
    const covered = next.some((proposal) => {
      const haystack = new Set(tokens(`${proposal.sourceText ?? ''} ${proposal.summary} ${proposal.info ?? ''}`));
      const shared = sentenceTokens.filter((token) => haystack.has(token)).length;
      return shared / sentenceTokens.length >= 0.5;
    });
    if (covered) continue;
    const at = rawText.toLocaleLowerCase().indexOf(sentence.toLocaleLowerCase());
    const earlier = next
      .map((proposal, index) => ({ proposal, index, at: sourceIndex(rawText, proposal) }))
      .filter((item) => item.at <= at)
      .sort((left, right) => right.at - left.at)[0];
    const target = earlier?.index ?? 0;
    next[target] = appendNote(next[target], `Kept from your words: ${sentence}`);
  }
  return next;
}

/** Run the one-act pass after all existing builders and before review. */
export function finalizeCaptureActs(input: {
  proposals: CaptureProposalItem[];
  rawText: string;
  todayIso?: string;
}): CaptureProposalItem[] {
  let acts = input.proposals.map((proposal) => enrichCaptureAct(proposal, input.rawText));
  acts = linkDependencies(acts, input.rawText);

  const seen = new Map<string, number>();
  const deduped: CaptureProposalItem[] = [];
  for (const act of acts) {
    const key = duplicateKey(act);
    const existingIndex = seen.get(key);
    if (existingIndex != null) {
      deduped[existingIndex] = mergeDuplicate(deduped[existingIndex], act);
      continue;
    }
    seen.set(key, deduped.length);
    deduped.push(act);
  }

  const ordered = deduped
    .map((proposal, index) => ({ proposal, index, at: sourceIndex(input.rawText, proposal) }))
    .sort((left, right) => left.at - right.at || left.index - right.index)
    .map((item) => item.proposal);
  return keptNoteProposals(ordered, input.rawText);
}
