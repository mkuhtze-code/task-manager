import type { CaptureProposalItem } from './proposal';

export type CaptureGraphTask = {
  id: string;
  text: string;
  status: string;
  jobId?: string | null;
  surfaceDate?: string | null;
  dueDate?: string | null;
};

export type CaptureGraphJob = {
  id: string;
  name: string;
  aliases?: string[];
};

export type CaptureGraphPlace = {
  id?: string;
  name: string;
  keywords?: string[];
};

export type CaptureGraphContext = {
  tasks: CaptureGraphTask[];
  jobs: CaptureGraphJob[];
  places: CaptureGraphPlace[];
  /** Explicit parent-surface focus, e.g. the Job currently being viewed. */
  currentJobId?: string | null;
};

export type ResolveCaptureProposalsInput = {
  rawText: string;
  proposals: CaptureProposalItem[];
  context: CaptureGraphContext;
};

function normalize(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function phraseOccurs(source: string, phrase: string): boolean {
  const normalizedPhrase = normalize(phrase);
  return !!normalizedPhrase && (' ' + normalize(source) + ' ').includes(' ' + normalizedPhrase + ' ');
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

/** Exact phrase first; otherwise a unique high-similarity workspace phrase. */
function phraseMatches(source: string, phrase: string): boolean {
  if (phraseOccurs(source, phrase)) return true;
  const sourceTokens = normalize(source).split(' ').filter(Boolean);
  const phraseTokens = normalize(phrase).split(' ').filter(Boolean);
  if (!phraseTokens.length || phraseTokens.length > sourceTokens.length) return false;
  if (!phraseTokens.some((token) => token.length >= 5)) return false;
  for (let start = 0; start <= sourceTokens.length - phraseTokens.length; start++) {
    const window = sourceTokens.slice(start, start + phraseTokens.length);
    if (window.every((token, index) => {
      const target = phraseTokens[index];
      if (token === target) return true;
      if (Math.min(token.length, target.length) < 3) return false;
      if (!editDistanceAtMostOne(token, target)) return false;
      return Math.min(token.length, target.length) / Math.max(token.length, target.length) >= 0.85;
    })) return true;
  }
  return false;
}

type JobResolution = { id: string | null; ambiguous: boolean };

function jobLabelMatches(source: string, label: string): boolean {
  if (phraseMatches(source, label)) return true;

  // Speakers often use the distinctive first word of a saved job name
  // ("Mellons" for "Mellons Bay", "Riverside" for "Riverside Apartments").
  // Treat that as a local mention so two jobs in one act remain ambiguous
  // instead of silently assigning the act to whichever full name matched.
  const distinctive = normalize(label).split(' ').find((token) =>
    token.length >= 5 && !['project', 'service', 'works'].includes(token)
  );
  return !!distinctive && normalize(source).split(' ').includes(distinctive);
}

function resolveJob(
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
): JobResolution {
  // Entity links and prefilled IDs are trusted only when their evidence
  // occurs inside this proposal's own source span. Utterance-level semantic
  // links must never leak an earlier job into a later act.
  const source = proposal.sourceText?.trim() || proposal.summary.trim();
  const locallyMentionedJobs = context.jobs.filter((job) =>
    [job.name, ...(job.aliases ?? [])].some((label) => jobLabelMatches(source, label))
  );
  if (locallyMentionedJobs.length > 1) return { id: null, ambiguous: true };

  const evidence = proposal.legacyFields?.entityLinks;
  const localSemanticJob = Array.isArray(evidence)
    ? evidence.find((item) => {
        if (!item || typeof item !== 'object') return false;
        const link = item as { kind?: unknown; entityId?: unknown; matchedSpan?: unknown };
        return link.kind === 'job' &&
          typeof link.entityId === 'string' &&
          typeof link.matchedSpan === 'string' &&
          phraseOccurs(source, link.matchedSpan);
      }) as { entityId: string } | undefined
    : undefined;

  if (localSemanticJob && context.jobs.some((job) => job.id === localSemanticJob.entityId)) {
    return { id: localSemanticJob.entityId, ambiguous: false };
  }

  const explicitIdIsLocal = !!proposal.jobId && context.jobs.some((job) =>
    job.id === proposal.jobId &&
    [job.name, ...(job.aliases ?? [])].some((label) => jobLabelMatches(source, label))
  );
  if (explicitIdIsLocal) return { id: proposal.jobId!, ambiguous: false };

  const matches = [
    ...new Map(
      context.jobs
        .filter((job) =>
          [job.name, ...(job.aliases ?? [])].some((label) => jobLabelMatches(source, label))
        )
        .map((job) => [job.id, job] as const),
    ).values(),
  ];

  if (matches.length > 1) return { id: null, ambiguous: true };
  return { id: matches[0]?.id ?? null, ambiguous: false };
}

function resolvePlace(
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
): string | null {
  // A location carried by an upstream semantic projection is not enough:
  // it must be named in this act's own source span.
  const source = proposal.sourceText?.trim() || proposal.summary.trim();
  if (proposal.locationText?.trim() && phraseMatches(source, proposal.locationText)) {
    return proposal.locationText;
  }

  const matches = context.places.filter((place) =>
    [place.name, ...(place.keywords ?? [])].some((label) => phraseMatches(source, label))
  );
  const distinct = [
    ...new Map(matches.map((place) => [normalize(place.name), place] as const)).values(),
  ];
  return distinct.length === 1 ? distinct[0].name : null;
}

const FILLER = new Set([
  'a', 'an', 'and', 'at', 'by', 'for', 'from', 'i', 'me', 'my', 'of', 'on',
  'please', 'remind', 'remember', 'the', 'to', 'tomorrow', 'today', 'tonight',
  'this', 'next', 'about', 'with', 're', 'regarding',
]);

function taskTokens(value: string): Set<string> {
  return new Set(normalize(value).split(' ').filter((token) => token && !FILLER.has(token)));
}

function taskSimilarity(left: string, right: string): number {
  const leftTokens = taskTokens(left);
  const rightTokens = taskTokens(right);
  if (!leftTokens.size || !rightTokens.size) return 0;

  const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  if (leftTokens.size === rightTokens.size && overlap === leftTokens.size) return 1;

  // A one-word overlap is not enough to join unrelated work.
  if (Math.min(leftTokens.size, rightTokens.size) < 2) return 0;
  return overlap / Math.max(leftTokens.size, rightTokens.size);
}

function resolveExistingTask(
  proposal: CaptureProposalItem,
  jobId: string | null,
  context: CaptureGraphContext,
): string | null {
  if (proposal.existingTaskId) return proposal.existingTaskId;

  const candidates = context.tasks
    .filter((task) => !['done', 'completed', 'closed'].includes(task.status))
    .map((task) => {
      const similarity = taskSimilarity(proposal.summary, task.text);
      const sameJob = !!jobId && !!task.jobId && jobId === task.jobId;
      return {
        task,
        similarity,
        score: similarity + (sameJob && similarity >= 0.8 ? 0.1 : 0),
      };
    })
    .filter((candidate) => candidate.similarity >= 0.8)
    .sort((left, right) => right.score - left.score);

  if (!candidates.length) return null;
  if (candidates.length > 1 && candidates[0].score - candidates[1].score < 0.08) {
    return null;
  }
  return candidates[0].task.id;
}

/**
 * Pure, conservative enrichment. It does not fetch, write, reorder, add,
 * remove, or reinterpret proposals. Ambiguity is represented as no link.
 */
export function resolveCaptureProposals(
  input: ResolveCaptureProposalsInput,
): CaptureProposalItem[] {
  return input.proposals.map((proposal) => {
    if (proposal.blocked) return { ...proposal };

    const jobMatch = resolveJob(proposal, input.context);
    const focusedJobId =
      !jobMatch.ambiguous &&
      input.context.currentJobId &&
      input.context.jobs.some((job) => job.id === input.context.currentJobId)
        ? input.context.currentJobId
        : null;
    const jobId = jobMatch.id ?? focusedJobId;
    const locationText = resolvePlace(proposal, input.context);
    const existingTaskId = resolveExistingTask(proposal, jobId, input.context);
    const resolved: CaptureProposalItem = { ...proposal };

    if (proposal.jobId && !input.context.jobs.some((job) => job.id === proposal.jobId)) {
      resolved.jobId = jobId;
    } else if (!proposal.jobId && jobId) {
      resolved.jobId = jobId;
    }
    if (!proposal.locationText && locationText) resolved.locationText = locationText;
    if (!proposal.existingTaskId && existingTaskId) resolved.existingTaskId = existingTaskId;

    // C4 never invents link semantics. An unresolved update is a create; a
    // pre-existing link operation remains a link for C3's explicit skip path.
    resolved.operation = (proposal.existingTaskId || existingTaskId)
      ? 'update'
      : proposal.operation === 'link' ? 'link' : 'create';

    return resolved;
  });
}
