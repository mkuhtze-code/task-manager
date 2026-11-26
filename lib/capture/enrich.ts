import type { CaptureInterpretation, CaptureProposalItem } from './proposal';
import type { CaptureGraphContext } from './resolve';
import type { CaptureProposalEnrichment } from '@/lib/enrichment/captureProposalSchema';

function tokens(value: string): Set<string> {
  return new Set(value.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
}
function groundedRewrite(candidate: string, source: string): boolean {
  const words = tokens(candidate);
  if (words.size < 2) return false;
  const sourceWords = tokens(source);
  const overlap = [...words].filter((word) => sourceWords.has(word)).length;
  return overlap >= Math.max(2, Math.ceil(words.size * 0.5));
}
function proposalEvidence(proposal: CaptureProposalItem): string {
  return [proposal.summary, proposal.sourceText].filter(Boolean).join(' ');
}
function suggest(
  proposal: CaptureProposalItem,
  field: 'summary' | 'estimateMins' | 'locationText' | 'jobId' | 'existingTaskId',
  suggestedValue: string | number,
  reason: string,
): CaptureProposalItem {
  const baseValue = proposal[field] ?? null;
  if (baseValue === suggestedValue) return proposal;
  const existing = Array.isArray(proposal.legacyFields?.geminiSuggestions)
    ? proposal.legacyFields.geminiSuggestions as Array<{ field?: string; status?: string }>
    : [];
  if (existing.some((item) => item.field === field && item.status === 'pending')) return proposal;
  const suggestion = { field, baseValue, suggestedValue, reason: reason.slice(0, 160), status: 'pending' as const };
  return {
    ...proposal,
    [field]: proposal[field],
    legacyFields: {
      ...(proposal.legacyFields ?? {}),
      geminiSuggested: true,
      geminiReason: reason.slice(0, 160),
      geminiSuggestions: [...existing, suggestion],
    },
  };
}

/** Enriches existing deterministic proposals only. Gemini cannot create, drop, split, or re-date acts. */
export function enrichCaptureInterpretation(input: {
  interpretation: CaptureInterpretation; graph: CaptureGraphContext; rawText: string;
  suggestions: CaptureProposalEnrichment | null;
}): CaptureInterpretation {
  const { interpretation, graph, suggestions } = input;
  if (!suggestions) return interpretation;
  const proposals = interpretation.proposals.map((item) => ({ ...item }));
  const byId = new Map(proposals.map((item) => [item.proposalId, item]));
  for (const suggestion of suggestions.jobSuggestions ?? []) {
    const item = byId.get(suggestion.proposalId);
    const evidence = item ? proposalEvidence(item) : '';
    const normalizedEvidence = ` ${evidence.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
    const mentionedJobs = graph.jobs.filter((job) =>
      [job.name, ...(job.aliases ?? [])].some((label) =>
        normalizedEvidence.includes(` ${label.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `)
      )
    );
    const job = mentionedJobs.length === 1 && mentionedJobs[0].id === suggestion.jobId ? mentionedJobs[0] : null;
    if (!item || item.blocked || item.jobId || suggestion.confidence < 0.7 || !job) continue;
    Object.assign(item, suggest(item, 'jobId', suggestion.jobId, 'Possible job link — confirm in review'));
  }
  for (const suggestion of suggestions.estimateSuggestions ?? []) {
    const item = byId.get(suggestion.proposalId);
    if (!item || item.blocked || (item.estimateMins != null && item.estimateMins > 0) || suggestion.confidence < 0.7) continue;
    Object.assign(item, suggest(item, 'estimateMins', suggestion.estimateMins, 'Suggested duration — confirm in review'));
  }
  for (const suggestion of suggestions.placeSuggestions ?? []) {
    const item = byId.get(suggestion.proposalId);
    if (!item || item.blocked || item.locationText?.trim() || suggestion.confidence < 0.7) continue;
    const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
    const raw = ' ' + normalize(proposalEvidence(item)) + ' ';
    const matches = graph.places.filter((place) =>
      [place.name, ...(place.keywords ?? [])].some((label) => {
        const phrase = normalize(label);
        return !!phrase && raw.includes(' ' + phrase + ' ');
      })
    );
    const unique = [...new Map(matches.map((place) => [normalize(place.name), place] as const)).values()];
    const uniquePlace = unique.length === 1 ? unique[0] : null;
    const suggested = uniquePlace != null && [uniquePlace.name, ...(uniquePlace.keywords ?? [])]
      .some((label) => normalize(label) === normalize(suggestion.locationText));
    if (!suggested || !uniquePlace) continue;
    Object.assign(item, suggest(item, 'locationText', uniquePlace.name, 'Possible place link — confirm in review'));
  }
  for (const suggestion of suggestions.taskUpdateSuggestions ?? []) {
    const item = byId.get(suggestion.proposalId);
    const matchingTasks = graph.tasks.filter((candidate) =>
      !['done', 'completed', 'closed'].includes(candidate.status) &&
      groundedRewrite(candidate.text, item?.sourceText || item?.summary || '')
    );
    const task = matchingTasks.length === 1 && matchingTasks[0].id === suggestion.existingTaskId
      ? matchingTasks[0] : null;
    if (!item || item.blocked || item.existingTaskId || !task || suggestion.confidence < 0.7) continue;
    Object.assign(item, suggest(item, 'existingTaskId', task.id,
      'Possible existing task match — confirm in review'));
  }
  for (const suggestion of suggestions.titleRevisions ?? []) {
    const item = byId.get(suggestion.proposalId);
    const source = item?.sourceText || item?.summary;
    if (!item || item.blocked || !groundedRewrite(suggestion.summary, source ?? '')) continue;
    Object.assign(item, suggest(item, 'summary', suggestion.summary.trim(), 'Suggested title wording — confirm in review'));
  }
  const actionable = proposals.filter((item) => !item.blocked);
  const outcome: CaptureInterpretation['outcome'] = actionable.length > 1 ? 'multiple' :
    actionable.length === 1 ? 'single' : proposals.length ? 'blocked' : interpretation.outcome;
  return { ...interpretation, outcome, proposals };
}
