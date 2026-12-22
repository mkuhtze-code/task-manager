/**
 * One server-side Capture entry point.
 *
 * Email ingest and agent/Claude proposals must interpret text exactly as the
 * typed UI does. This module loads the same context and the same learned,
 * user-accepted corrections, then calls the single interpretation seam.
 *
 * The rewrite itself still happens once, inside `interpretCapture`. Routes
 * must not add their own lexicon or replacement logic.
 */

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  assertCompleteWorkspaceContext,
  captureGraphFromWorkspaceContext,
  loadWorkspaceContext,
} from '@/lib/context/workspaceContext';
import { interpretCapture } from './interpret';
import type { CaptureInterpretation, CaptureProposalItem } from './proposal';
import { jobCodesFromName, type CaptureGraphContext } from './resolve';
import { findNzDateTimes } from './nzDateTime';
import { isCaptureLabelOnly } from './captureSemantics';
import { stripCaptureSignatureBlocks } from './signature';
import { hasFreeTextAction } from './freeTextParser';
import type { CaptureSpeechCorrectionEntry } from './speechDictionary';
import { applyListAppendAttachment, listAppendCandidates, parseListAppendWording } from './listAppend';
import {
  LEARNED_KINDS,
  type LearnedLexiconEvidence,
  type LearnedLexiconKind,
  type LearnedLexiconOrigin,
} from './learnedLexicon';

export type ServerCaptureContext = {
  graph: CaptureGraphContext;
  acceptedCorrections: CaptureSpeechCorrectionEntry[];
  /** Durable mirror of the personal model's learned rules. */
  learnedEvidence: LearnedLexiconEvidence[];
};

const EMPTY_GRAPH: CaptureGraphContext = { tasks: [], jobs: [], places: [] };
const LEARNED_ORIGINS: LearnedLexiconOrigin[] = [
  'explicit_correction',
  'name_alias',
  'repeated_usage',
];

function validCorrections(rows: unknown): CaptureSpeechCorrectionEntry[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const { source_token, target_token } = row as Record<string, unknown>;
    if (typeof source_token !== 'string' || typeof target_token !== 'string') return [];
    return [{ source_token, target_token }];
  });
}

function validLearnedEvidence(rows: unknown): LearnedLexiconEvidence[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const { source_token, target_token, origin, evidence_count, kind } = row as Record<string, unknown>;
    if (typeof source_token !== 'string' || typeof target_token !== 'string') return [];
    if (typeof origin !== 'string' || !LEARNED_ORIGINS.includes(origin as LearnedLexiconOrigin)) return [];
    if (typeof evidence_count !== 'number' || !Number.isFinite(evidence_count)) return [];
    return [{
      spoken: source_token,
      preferred: target_token,
      origin: origin as LearnedLexiconOrigin,
      evidence: evidence_count,
      kind: typeof kind === 'string' && LEARNED_KINDS.includes(kind as LearnedLexiconKind)
        ? kind as LearnedLexiconKind
        : 'word',
    }];
  });
}

/**
 * Load the authorised task/job/place graph and the user's accepted token
 * corrections in one round trip group.
 *
 * A missing dictionary table (migration not applied) must not block capture.
 * Context failures do block it, because acting without the user's work would
 * create duplicates.
 */
export async function loadServerCaptureContext(
  userId: string,
): Promise<{ context: ServerCaptureContext; error: string | null }> {
  const lookahead = () => loadWorkspaceContext({
    userId,
    scope: 'lookahead',
    includeSavedPlaces: true,
    includeFuture: true,
    horizonDays: 14,
    maxTasks: 1000,
    maxJobs: 1000,
    maxMeetings: 1000,
    maxTrips: 200,
    maxTripDays: 500,
    maxActivities: 1000,
    orderTasks: false,
  });
  const base = () => loadWorkspaceContext({
    userId,
    scope: 'base',
    timeZone: 'Pacific/Auckland',
    includeSavedPlaces: true,
    orderTasks: false,
  });
  const workspaceRead = lookahead()
    .catch(() => base())
    .then((workspace) => ({ workspace, error: null as unknown }))
    .catch((error: unknown) => ({ workspace: null, error }));
  const [workspaceResult, corrections, learned] = await Promise.all([
    workspaceRead,
    supabaseAdmin.from('capture_speech_dictionary')
      .select('source_token,target_token').eq('user_id', userId),
    supabaseAdmin.from('capture_learned_rules')
      .select('source_token,target_token,origin,evidence_count,kind').eq('user_id', userId),
  ]);

  const emptyError = {
    context: {
      graph: EMPTY_GRAPH,
      acceptedCorrections: [],
      learnedEvidence: [],
    },
    error: 'Could not load the authorised Capture context.',
  };
  if (!workspaceResult.workspace) {
    console.error('[capture] context read failed', workspaceResult.error instanceof Error ? workspaceResult.error.message : workspaceResult.error);
    return emptyError;
  }
  const workspace = workspaceResult.workspace;
  try {
    assertCompleteWorkspaceContext(workspace, ['tasks', 'jobs']);
  } catch {
    return emptyError;
  }
  if (workspace.issues.some((issue) => issue.domain === 'savedPlaces')) {
    return emptyError;
  }

  const graph: CaptureGraphContext = captureGraphFromWorkspaceContext(workspace);
  return {
    context: {
      graph,
      acceptedCorrections: corrections.error ? [] : validCorrections(corrections.data),
      learnedEvidence: learned.error ? [] : validLearnedEvidence(learned.data),
    },
    error: null,
  };
}

/** Workspace names and aliases, identical to the typed Capture lexicon. */
export function captureLexicon(graph: CaptureGraphContext): string[] {
  return [
    ...graph.jobs.flatMap((job) => [job.name, ...(job.aliases ?? [])]),
    ...graph.places.flatMap((place) => [place.name, ...(place.keywords ?? [])]),
  ];
}

/**
 * Interpret server-supplied text through the shared deterministic compiler,
 * with the learned evidence the user has already accepted.
 */
export function interpretServerCapture(input: {
  text: string;
  userId: string;
  todayIso: string;
  context: ServerCaptureContext;
}): CaptureInterpretation {
  const signature = stripCaptureSignatureBlocks(input.text);
  const effectiveText = signature.text;
  if (!effectiveText) {
    return {
      rawText: input.text.trim(),
      outcome: 'none',
      proposals: [],
      message: null,
      ...(signature.strippedLines.length
        ? { ignored: signature.strippedLines.map((sourceText) => ({ sourceText, reason: 'Email signature or footer ignored; not a task.' })) }
        : {}),
    };
  }
  const interpretation = interpretCapture({
    text: effectiveText,
    source: 'text',
    todayIso: input.todayIso,
    userId: input.userId,
    lexicon: captureLexicon(input.context.graph),
    acceptedCorrections: input.context.acceptedCorrections,
    learnedEvidence: input.context.learnedEvidence,
  });
  const graph = input.context.graph;
  const jobNames = new Set(graph.jobs.flatMap((job) => [job.name, ...(job.aliases ?? [])])
    .map((name) => name.trim().toLocaleLowerCase()).filter(Boolean));
  // Narrative headings and closing filler are context, not tasks. Bare job
  // names are anchors, never tasks. This is a comprehension filter, not a gate.
  const isNoise = (proposal: CaptureProposalItem) => {
    if (isCaptureLabelOnly(proposal.summary) || isCaptureLabelOnly(proposal.sourceText ?? '')) return true;
    const summary = proposal.summary.trim().toLocaleLowerCase().replace(/[\s\-–—:]+$/g, '');
    const source = (proposal.sourceText ?? '').trim().toLocaleLowerCase().replace(/[\s\-–—:]+$/g, '');
    if (jobNames.has(summary) || jobNames.has(source)) return true;
    return /^(?:final thing\b|just to be clear\b|heading north\b|service sometime\b)|\bare due again soon\b/i.test(source || summary);
  };
  let proposals = interpretation.proposals.filter((proposal) => !isNoise(proposal));
  // A weakly punctuated dump can join two clear actions into one fragment
  // ("... council Inspection with confirm the flashing"). Split at explicit
  // action boundaries before isolated recovery.
  const ACTION_BOUNDARY_RE = /\s+(?:with|and\s+then|then|and\s+also|also|and)\s+(?=(?:confirm|check|call|ring|phone|email|send|order|buy|purchase|measure|inspect|finish|complete|pay|book|schedule|pick|drop|get|go|head|drive|travel|visit|remind|tell|ask|fix|repair|install|clean|review|update|submit|print|prepare|draft|write|quote|invoice|chase|follow\s+up|file|lodge|arrange|organise|organize)\b)/i;
  // Recover a clearly action-led clause from a long rambling note when the
  // whole-dump pass dropped it. Isolated interpretation keeps dates local.
  const segments = effectiveText.split(/(?<=[.!?])\s+|\r?\n+|\s*;\s*/).flatMap((part) => part.split(ACTION_BOUNDARY_RE)).map((part) => part.trim()).filter((part) => part.length >= 8);
  if (segments.length > 1) {
    const norm = (value: string) => value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const covered = proposals.map((proposal) => {
      const source = proposal.sourceText ?? '';
      // A broad source span that swallowed a second action must not hide that
      // action from isolated recovery; cover only its own summary in that case.
      return norm((ACTION_BOUNDARY_RE.test(source) ? proposal.summary : source) + ' ' + proposal.summary);
    });
    for (const segment of segments) {
      const segmentNorm = norm(segment);
      if (!segmentNorm) continue;
      const tokens = segmentNorm.split(' ').filter((token) => token.length >= 4);
      const alreadyCovered = covered.some((source) => source.includes(segmentNorm) || (tokens.length > 0 && tokens.filter((token) => source.includes(token)).length / tokens.length >= 0.6));
      if (alreadyCovered) continue;
      if (!hasFreeTextAction(segment, input.todayIso) &&
          !/\b(?:remind|measure|variation\s+claim)\b/i.test(segment)) continue;
      const recovered = interpretCapture({
        text: segment, source: 'text', todayIso: input.todayIso, userId: input.userId,
        lexicon: captureLexicon(graph), acceptedCorrections: input.context.acceptedCorrections, learnedEvidence: input.context.learnedEvidence,
      }).proposals.filter((proposal) => !isNoise(proposal));
      for (const proposal of recovered) {
        const key = norm(proposal.summary);
        if (!key || proposals.some((existing) => norm(existing.summary) === key)) continue;
        proposals.push({ ...proposal, sourceText: segment });
        covered.push(norm(segment + ' ' + proposal.summary));
      }
    }
  }
  // A dictation with weak punctuation can join two clear actions into one
  // fragment ("... council Inspection with confirm the flashing"). Split at
  // an explicit action boundary so each action keeps its own card.
  proposals = proposals.flatMap((proposal) => {
    if (proposal.subtaskParentTaskId || proposal.meetingKind) return [proposal];
    const source = (proposal.sourceText ?? '').trim();
    if (!source || !ACTION_BOUNDARY_RE.test(source)) return [proposal];
    const parts = source.split(ACTION_BOUNDARY_RE).map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) return [proposal];
    const expanded: CaptureProposalItem[] = [];
    for (const part of parts) {
      const partResult = interpretCapture({
        text: part,
        source: 'text',
        todayIso: input.todayIso,
        userId: input.userId,
        lexicon: captureLexicon(graph),
        acceptedCorrections: input.context.acceptedCorrections,
        learnedEvidence: input.context.learnedEvidence,
      });
      const viable = partResult.proposals.filter((item) => !item.blocked && !isNoise(item));
      if (!viable.length) continue;
      expanded.push(...viable.map((item) => ({
        ...item,
        sourceText: part,
        ...(proposal.jobId ? { jobId: proposal.jobId } : {}),
      })));
    }
    return expanded.length > 1 ? expanded : [proposal];
  });

  // Fields belong to the clause that states them. Clear a carried clock or
  // date when this item's own words contain neither. Both cues use the shared
  // NZ date/time parser so MCP and email match typed Capture.
  const clockCue = /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b|\b\d{1,2}:\d{2}\b/i;
  const hasTemporalCue = (value: string) => findNzDateTimes(value, input.todayIso).length > 0;
  proposals = proposals.map((proposal) => {
    if (proposal.meetingKind) return proposal;
    const local = (proposal.sourceText ?? '') + ' ' + proposal.summary;
    const next = { ...proposal };
    if (next.intendedTime && !clockCue.test(local) && !findNzDateTimes(local, input.todayIso).some((item) => item.time)) next.intendedTime = null;
    if (!hasTemporalCue(local)) {
      next.surfaceDate = null;
      next.dueDate = null;
    }
    return next;
  });
  // One clear job named anywhere in the capture links every new item. Matching
  // is by whole normalized token sequence (name, alias, client or job code), so
  // "12" never matches "120", "St" never matches "Street", and short names do
  // not steal an unrelated capture.
  const tokensOf = (value: string) => value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const textTokens = tokensOf(effectiveText);
  const containsTokens = (phraseTokens: string[]) => {
    if (phraseTokens.length === 0) return false;
    for (let start = 0; start <= textTokens.length - phraseTokens.length; start += 1) {
      if (phraseTokens.every((token, offset) => textTokens[start + offset] === token)) return true;
    }
    return false;
  };
  const jobMentioned = (job: CaptureGraphContext['jobs'][number]) => {
    const labels = [job.name, ...(job.aliases ?? []), ...(job.client ? [job.client] : [])]
      .map(tokensOf)
      .filter((tokens) => tokens.length > 0);
    for (const tokens of labels) {
      const joined = tokens.join('');
      // Short word labels are too ambiguous for auto-linking; numeric codes
      // still link when the whole code token matches exactly.
      if (!/\d/.test(joined) && joined.length < 3) continue;
      if (joined.length < 2) continue;
      if (containsTokens(tokens)) return true;
    }
    const codes = [...(job.codes ?? []), ...jobCodesFromName(job.name)]
      .map(tokensOf)
      .filter((tokens) => tokens.length > 0 && tokens.join('').length >= 2);
    return codes.some((tokens) => containsTokens(tokens));
  };
  const mentionedJobs = graph.jobs.filter(jobMentioned);
  if (mentionedJobs.length === 1) {
    const jobId = mentionedJobs[0].id;
    proposals = proposals.map((proposal) =>
      proposal.operation === 'create' && !proposal.subtaskParentTaskId
        ? { ...proposal, jobId }
        : proposal,
    );
  }
  proposals = applyListAppendAttachment({
    text: effectiveText,
    proposals,
    candidates: listAppendCandidates(graph.tasks),
  });
  if (parseListAppendWording(effectiveText) && !proposals.some((proposal) => proposal.subtaskParentTaskId)) {
    proposals = proposals.map((proposal) => ({
      ...proposal,
      legacyFields: { ...(proposal.legacyFields ?? {}), listAppendUnavailable: parseListAppendWording(effectiveText)?.target ?? null },
    }));
  }
  // Recompute explicit ignored sentences after server filtering and recovery.
  // A sentence whose proposal was filtered as narrative still ends as an
  // explicit ignored item with a reason, never a silent drop.
  const normalizeSentence = (value: string) => value.normalize('NFKC').toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const proposalTexts = proposals
    .flatMap((proposal) => [proposal.sourceText, proposal.summary])
    .filter((value): value is string => !!value?.trim())
    .map(normalizeSentence)
    .filter(Boolean);
  const previousReasons = new Map((interpretation.ignored ?? []).map((item) => [normalizeSentence(item.sourceText), item.reason]));
  const ignored: Array<{ sourceText: string; reason: string }> = [];
  for (const sentence of effectiveText.split(/(?<=[.!?…])\s+|\r?\n+|\s*;\s*/).map((value) => value.trim()).filter(Boolean)) {
    const key = normalizeSentence(sentence);
    if (!key) continue;
    const covered = proposalTexts.some((text) => text === key || text.includes(key) || key.includes(text));
    if (covered) continue;
    ignored.push({
      sourceText: sentence,
      reason: previousReasons.get(key) ?? 'Not interpreted as a task or commitment; kept as capture evidence.',
    });
  }
  for (const line of signature.strippedLines) {
    if (!ignored.some((item) => item.sourceText === line)) {
      ignored.push({ sourceText: line, reason: 'Email signature or footer ignored; not a task.' });
    }
  }
  return {
    ...interpretation,
    rawText: input.text.trim(),
    proposals,
    ...(ignored.length ? { ignored } : { ignored: [] }),
  };
}
