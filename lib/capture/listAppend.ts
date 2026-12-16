/**
 * "Add X to Y list" — attach a subtask to a real task or list.
 *
 * When the person names a target that matches one of their existing tasks or
 * lists, review shows the item as a subtask of that task instead of a new
 * task. When nothing matches, the capture keeps its normal interpretation.
 *
 * This module only reshapes a proposal for review. It never writes anything.
 */
import type { CaptureProposalItem } from './proposal';

export type ListAppendParent = { id: string; name: string };

export type ParsedListAppend = { item: string; target: string };

export type ListAppendAttachment = { item: string; parent: ListAppendParent };

/** "add X to Y list", "put X on Y list", "add X to Y". */
const ADD_TO_LIST_RE =
  /^(?:add|put|include|stick|throw)\s+(.+)\s+(?:to|on|onto)\s+(?:my\s+|the\s+|our\s+)?(.+?)(?:\s+lists?)?$/i;

/** "X to Y list" (no leading verb). */
const BARE_TO_LIST_RE =
  /^(.+)\s+(?:to|on|onto)\s+(?:my\s+|the\s+|our\s+)?(.+?)\s+lists?$/i;

const NOT_A_LIST_TARGET_RE =
  /^(?:today|tomorrow|tonight|yesterday|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|arvo|lunch|smoko|now|later)\b/i;

function cleanPart(value: string): string {
  return value
    .trim()
    .replace(/[.!?]+$/g, '')
    .replace(/^(?:the|a|an|my|our)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseListAppendWording(text: string): ParsedListAppend | null {
  const trimmed = text.trim().replace(/[.!?]+$/g, '').trim();
  if (!trimmed) return null;
  // One short instruction only. A dump with more sentences keeps its normal
  // interpretation.
  if (/[.!?;]\s/.test(trimmed)) return null;
  const match = trimmed.match(ADD_TO_LIST_RE) ?? trimmed.match(BARE_TO_LIST_RE);
  if (!match) return null;
  const item = cleanPart(match[1]);
  const target = cleanPart(match[2]).replace(/\s+lists?$/i, '').trim();
  if (!item || !target) return null;
  if (NOT_A_LIST_TARGET_RE.test(target)) return null;
  return { item, target };
}

/**
 * Comparison key for a task or list name. Case is ignored, and a common list
 * ending ("list", "lists", "checklist") is ignored too.
 */
export function normalizeListName(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:list|lists|checklist|checklists)$/u, '')
    .trim();
}

/** Find the one existing task or list whose name matches the spoken target. */
export function matchListAppendParent(
  target: string,
  candidates: readonly ListAppendParent[],
): ListAppendParent | null {
  const wanted = normalizeListName(target);
  if (!wanted) return null;
  const matches = candidates.filter((candidate) =>
    !!candidate.id && normalizeListName(candidate.name) === wanted
  );
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  // Prefer the task that is explicitly named as a list.
  const listNamed = matches.filter((candidate) =>
    /\b(?:list|lists|checklist|checklists)\s*$/i.test(candidate.name)
  );
  if (listNamed.length === 1) return listNamed[0];
  return null;
}

export function findListAppendAttachment(
  text: string,
  candidates: readonly ListAppendParent[],
): ListAppendAttachment | null {
  const parsed = parseListAppendWording(text);
  if (!parsed) return null;
  const parent = matchListAppendParent(parsed.target, candidates);
  return parent ? { item: parsed.item, parent } : null;
}

/** Build unique name candidates from the owner's tasks and lists. */
export function listAppendCandidates(
  ...sources: ReadonlyArray<
    ReadonlyArray<{ id: string; text?: string | null; name?: string | null }> | null | undefined
  >
): ListAppendParent[] {
  const seen = new Set<string>();
  const out: ListAppendParent[] = [];
  for (const source of sources) {
    for (const task of source ?? []) {
      const name = (task.name ?? task.text ?? '').trim();
      if (!task.id || !name || seen.has(task.id)) continue;
      seen.add(task.id);
      out.push({ id: task.id, name });
    }
  }
  return out;
}

function stableId(rawText: string, discriminator: string): string {
  const value = `${rawText}\u0000${discriminator}`;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `capture-${(hash >>> 0).toString(36)}`;
}

/**
 * When the line is "add X to Y list" and Y is one of the owner's real tasks
 * or lists, return the single subtask proposal attached to Y. Otherwise return
 * the proposals unchanged, so capture keeps its current behaviour.
 */
export function applyListAppendAttachment(input: {
  text: string;
  proposals: CaptureProposalItem[];
  candidates: readonly ListAppendParent[];
}): CaptureProposalItem[] {
  const attachment = findListAppendAttachment(input.text, input.candidates);
  if (!attachment) return input.proposals;
  const item = attachment.item.charAt(0).toLocaleUpperCase() + attachment.item.slice(1);
  return [{
    proposalId: stableId(input.text, `list-append:${attachment.parent.id}:${item}`),
    operation: 'create',
    summary: item,
    sourceText: input.text.trim(),
    surfaceDate: null,
    dueDate: null,
    intendedTime: null,
    timeRole: 'act',
    bookingAsAct: false,
    triggerCondition: null,
    estimateMins: null,
    existingTaskId: null,
    jobId: null,
    locationText: null,
    blocked: false,
    blockReason: null,
    selected: true,
    status: 'pending',
    confidence: 0.95,
    reason: 'append_to_list_parent',
    subtaskParentTaskId: attachment.parent.id,
    subtaskParentName: attachment.parent.name,
    legacyFields: {
      kind: 'subtask',
      actionVerb: 'add',
      objectText: item,
      targetList: attachment.parent.name,
      actionConfidence: 'high',
    },
  }];
}
