import type { CaptureProposalItem } from './proposal';
import { isExplicitStreetAddress, stripCaptureLabelPrefix } from './captureSemantics';
import { applyCrossMessageUnderstanding } from './crossMessage';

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
  /** Client name held on the job. */
  client?: string | null;
  /** Job codes taken from the job name, for example "2451" or "H-2451". */
  codes?: string[];
};

export type CaptureGraphPlace = {
  id?: string;
  name: string;
  keywords?: string[];
};

export type CaptureGraphMeeting = {
  id: string;
  text: string;
  startAt?: string | null;
  durationMins?: number | null;
  jobId?: string | null;
  locationText?: string | null;
  status?: string | null;
};

export type CaptureGraphActivity = {
  id: string;
  text: string;
  locationText?: string | null;
  jobId?: string | null;
  tripDayId?: string | null;
  date?: string | null;
  status?: string | null;
};

export type CaptureGraphPerson = {
  id: string;
  name: string;
  aliases?: string[];
};

export type CaptureGraphContext = {
  tasks: CaptureGraphTask[];
  jobs: CaptureGraphJob[];
  places: CaptureGraphPlace[];
  /** Saved meetings for correction and travel matching. */
  meetings?: CaptureGraphMeeting[];
  /** Saved trip stops for correction matching. */
  activities?: CaptureGraphActivity[];
  /** Existing contacts, already loaded for Capture. */
  people?: CaptureGraphPerson[];
  /** Workspace timezone used only to read the local date of saved records. */
  timeZone?: string | null;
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
  if (a.length === b.length) {
    const differences: number[] = [];
    for (let index = 0; index < a.length; index++) {
      if (a[index] !== b[index]) differences.push(index);
      if (differences.length > 2) break;
    }
    if (
      differences.length === 2 &&
      differences[1] === differences[0] + 1 &&
      a[differences[0]] === b[differences[1]] &&
      a[differences[1]] === b[differences[0]]
    ) return true;
  }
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

/**
 * A job code is any short letter/number token inside the job name, such as
 * "2451" in "Henderson 2451" or "H-2451". The code stays part of the name; it
 * is only an extra way to recognise the same job in speech.
 */
export function jobCodesFromName(name: string): string[] {
  const matches = name.match(/\b[A-Za-z]{0,3}[- ]?\d{2,6}\b/g) ?? [];
  return [...new Set(matches.map((value) => value.replace(/\s+/g, ' ').trim()).filter(Boolean))];
}

function jobCodeMatches(source: string, job: CaptureGraphJob): boolean {
  const codes = [...(job.codes ?? []), ...jobCodesFromName(job.name)];
  if (!codes.length) return false;
  const padded = ` ${normalize(source)} `;
  return codes.some((code) => {
    const normalized = normalize(code);
    // A one-character numeric code would match almost any capture.
    if (normalized.replace(/\s+/g, '').length < 2) return false;
    return !!normalized && padded.includes(` ${normalized} `);
  });
}

function jobLabelMatches(source: string, label: string): boolean {
  const normalizedLabel = normalize(label);
  const joined = normalizedLabel.replace(/\s+/g, '');
  // Very short word labels are ambiguous; numeric codes have their own exact
  // token matcher. Require at least three characters for word labels.
  if (!/\d/.test(joined) && joined.length < 3) return false;
  if (phraseMatches(source, label)) return true;

  // Speakers often use the distinctive first word of a saved job name
  // ("Mellons" for "Mellons Bay", "Riverside" for "Riverside Apartments").
  const distinctive = normalizedLabel.split(' ').find((token) =>
    token.length >= 5 && !['project', 'service', 'works'].includes(token)
  );
  return !!distinctive && normalize(source).split(' ').includes(distinctive);
}

function weakForJobMatches(source: string, context: CaptureGraphContext): CaptureGraphJob[] {
  const tokens = normalize(source).split(' ');
  const forIndexes = tokens.flatMap((token, index) => token === 'for' ? [index] : []);
  if (!forIndexes.length || tokens.includes('job')) return [];
  return context.jobs.filter((job) => {
    // A full Job name in this act is strong evidence. Do not let its address
    // alias turn the same exact mention into a weak "for <first word>" match.
    if (phraseMatches(source, job.name)) return false;
    const distinctive = normalize(job.name).split(' ').find((token) =>
      token.length >= 5 && !['project', 'service', 'works'].includes(token)
    );
    return !!distinctive && forIndexes.some((index) => {
      const mention = tokens[index + 1] ?? '';
      return mention === distinctive || editDistanceAtMostOne(mention, distinctive);
    });
  });
}
function jobsMentionedIn(text: string, context: CaptureGraphContext): CaptureGraphJob[] {
  return [
    ...new Map(
      context.jobs
        .filter((job) =>
          [job.name, ...(job.aliases ?? []), ...(job.client ? [job.client] : [])]
            .some((label) => jobLabelMatches(text, label)) ||
          jobCodeMatches(text, job)
        )
        .map((job) => [job.id, job] as const),
    ).values(),
  ];
}

// A proposal can inherit a source span covering the whole spoken dump. Narrow
// that span to the clause most strongly represented by the proposal summary
// before resolving its Job. Action boundaries are included because dictation
// frequently omits punctuation between adjacent acts.
function proposalLocalSource(source: string, summary: string): string {
  const actionLead = '(?:call|email|send|message|text|photograph|inspect|invoice|order|buy|purchase|prepare|print|schedule|book|meet|remind|ping|follow\\s+up|pick\\s+up|pick|drop\\s+off|drop|collect|fetch|grab|deliver|ask|tell|pay|confirm|chase|reply|review|arrange|move|clean|check|head|drive|travel|visit|finish|complete|get|write|tomorrow|today|yesterday)';
  const clauses = source
    .split(new RegExp(`(?<=[.!?;])\\s+|\\r?\\n+|\\s+(?=${actionLead}\\b)|,\\s*(?:and\\s+)?(?=${actionLead}\\b)`, 'i'))
    .map((part) => part.trim())
    .filter(Boolean);
  if (clauses.length < 2) return source;

  const summaryTokens = [...new Set(normalize(summary).split(' ').filter((token) =>
    token.length >= 4 && !['with', 'from', 'that', 'this', 'them', 'they', 'your', 'about'].includes(token)
  ))];
  if (summaryTokens.length === 0) return source;

  const scored = clauses.map((clause) => ({
    clause,
    score: summaryTokens.reduce((total, token) =>
      total + (normalize(clause).split(' ').includes(token) ? 1 : 0), 0
    ),
  }));
  const best = Math.max(...scored.map((item) => item.score));
  if (best === 0) return source;
  const winners = scored.filter((item) => item.score === best);
  return winners.length === 1 ? winners[0].clause : winners.map((item) => item.clause).join(' ');
}

const ACTION_BETWEEN_JOB_ANCHOR_RE = /\b(?:call|email|send|message|text|inspect|measure|photograph|drive|head|travel|visit|meet|check|quote|invoice|prepare|clean|sort|repair|install|fix|book|schedule|organise|organize|collect|pick\s+up|drop\s+off|attend|review|confirm|chase|pay|reply|work)\b/i;

function nearestScopedJob(
  rawText: string,
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
): JobResolution | null {
  const source = proposal.sourceText?.trim() || proposal.summary.trim();
  const localSource = proposalLocalSource(source, proposal.summary);
  const rawLower = rawText.toLocaleLowerCase();
  const lookupPhrase = [localSource, proposal.summary, source]
    .map((value) => value.trim())
    .find((value) => value && rawLower.includes(value.toLocaleLowerCase()));
  if (!lookupPhrase) return null;
  const proposalStart = rawLower.indexOf(lookupPhrase.toLocaleLowerCase());
  if (proposalStart < 0) return null;

  const sentenceStart = Math.max(
    rawLower.lastIndexOf('.', proposalStart),
    rawLower.lastIndexOf(';', proposalStart),
    rawLower.lastIndexOf('\n', proposalStart),
  ) + 1;
  const boundaryIndex = (needle: string, from: number): number => {
    let index = rawLower.indexOf(needle, from);
    while (index >= 0) {
      const before = index === 0 ? '' : rawLower[index - 1];
      const after = rawLower[index + needle.length] ?? '';
      if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return index;
      index = rawLower.indexOf(needle, index + 1);
    }
    return -1;
  };
  const matches: Array<{ id: string; index: number }> = [];
  for (const job of context.jobs) {
    for (const label of [job.name, ...(job.aliases ?? [])]) {
      const needle = label.toLocaleLowerCase().trim();
      if (!needle || needle.replace(/[^a-z0-9]/g, '').length < 3) continue;
      let index = boundaryIndex(needle, sentenceStart);
      while (index >= sentenceStart && index < proposalStart) {
        const gap = rawText.slice(index + needle.length, proposalStart);
        const prefix = rawLower.slice(Math.max(sentenceStart, index - 16), index);
        // Only an explicit spatial/job preposition immediately before the
        // label scopes this proposal; arbitrary earlier mentions do not.
        const explicitlyScoped = /\b(?:at|for|on|in|near|from|to)\s+(?:the\s+)?$/i.test(prefix);
        if (
          explicitlyScoped &&
          gap.length <= 24 &&
          !ACTION_BETWEEN_JOB_ANCHOR_RE.test(gap) &&
          // Sequential scope only carries inside the same clause; a comma or
          // conjunction means the next act is a sibling, not a continuation.
          // A bare clause-initial comma ("At Riverside Apartments, invoice...")
          // is still the same clause.
          (!/[,;]|\b(?:and|then|but)\b/i.test(gap) || /^\s*,\s*$/.test(gap))
        ) {
          matches.push({ id: job.id, index });
        }
        index = boundaryIndex(needle, index + needle.length);
      }
    }
  }
  if (!matches.length) return null;
  const latestIndex = Math.max(...matches.map((match) => match.index));
  const ids = [...new Set(matches.filter((match) => match.index === latestIndex).map((match) => match.id))];
  return ids.length === 1 ? { id: ids[0], ambiguous: false } : { id: null, ambiguous: true };
}

function resolveJob(
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
  rawText: string,
): JobResolution {
  // Source spans can contain adjacent acts. Prefer the proposal's own summary
  // and semantic object text before considering the broader source span.
  const source = proposal.sourceText?.trim() || proposal.summary.trim();
  const summary = proposal.summary.trim();
  const sourceMatches = jobsMentionedIn(source, context);
  const localSource = proposalLocalSource(source, summary);
  const localSourceMatches = jobsMentionedIn(localSource, context);
  // Only a full multi-word Job name/alias can override a broader source
  // span. A single distinctive word is useful for local recall, but is not
  // enough to silently assign a Job when several are present in the dump.
  const summaryMatches = summary
    ? context.jobs.filter((job) =>
        [job.name, ...(job.aliases ?? [])].some((label) =>
          phraseOccurs(summary, label) ||
          (normalize(label).split(' ').length >= 2 && phraseMatches(summary, label))
        )
      )
    : [];
  const weakForMatches = weakForJobMatches(source, context);
  const rawObjectText = proposal.legacyFields?.objectText;
  const objectText = typeof rawObjectText === 'string' ? rawObjectText.trim() : '';
  const objectMatches = objectText ? jobsMentionedIn(objectText, context) : [];

  const rawLocalSource = proposalLocalSource(rawText, summary);
  const rawLocalMatches = jobsMentionedIn(rawLocalSource, context);
  const scopedJob = nearestScopedJob(rawText, proposal, context);
  const conflictingNarrowEvidence =
    summaryMatches.length > 1 ||
    rawLocalMatches.length > 1 ||
    localSourceMatches.length > 1 ||
    objectMatches.length > 1;

  if (weakForMatches.length) {
    const weakIds = new Set(weakForMatches.map((job) => job.id));
    const otherRawMentions = rawLocalMatches.filter((job) => !weakIds.has(job.id));
    if (otherRawMentions.length || rawLocalMatches.length > weakForMatches.length) {
      return { id: null, ambiguous: true };
    }
    if (summaryMatches.length === 0) return { id: null, ambiguous: false };
  }

  // An explicit full Job name in the proposal's own summary is stronger than
  // broader source-span matches from neighbouring acts.
  if (summaryMatches.length === 1) {
    return { id: summaryMatches[0].id, ambiguous: false };
  }
  if (conflictingNarrowEvidence) return { id: null, ambiguous: true };
  // Prefer the clause-local span recovered from the complete utterance.
  // This prevents clipped proposal spans from losing their own job anchor
  // while keeping sibling job scopes independent.
  if (rawLocalMatches.length === 1) {
    return { id: rawLocalMatches[0].id, ambiguous: false };
  }
  // When the upstream source span covers multiple acts, resolve against the
  // clause whose action/content best matches this proposal, not another act's
  // semantic object projection.
  if (localSourceMatches.length === 1) {
    return { id: localSourceMatches[0].id, ambiguous: false };
  }
  // When the proposal span omits a preceding "At [Job]" anchor, carry the
  // nearest explicit job scope forward to this act. A later job anchor resets
  // that scope, so sibling acts in one dump do not share a global job ID.
  if (scopedJob) return scopedJob;

  // Without proposal-local or sequential scope evidence, multiple Jobs in
  // the utterance remain ambiguous rather than being globally assigned.
  if (
    localSourceMatches.length === 0 &&
    objectMatches.length === 0 &&
    rawLocalMatches.length > 1
  ) {
    return { id: null, ambiguous: true };
  }
  // A stale semantic object can name a neighbouring Job even when the
  // proposal's own source span identifies a different single Job. Prefer the
  // source-local match in that case; never let objectText override it.
  const objectIsPresentInSource = !!objectText && phraseOccurs(source, objectText);
  if (
    objectMatches.length === 1 &&
    sourceMatches.length === 1 &&
    objectMatches[0].id !== sourceMatches[0].id &&
    !objectIsPresentInSource
  ) {
    return { id: sourceMatches[0].id, ambiguous: false };
  }
  // A semantic object is valid only when its matching Job belongs to the
  // proposal-local clause. A matching name elsewhere in a broad utterance is
  // not enough to attach an unrelated act to that Job.
  if (objectMatches.length === 1 && sourceMatches.length > 1) {
    return { id: null, ambiguous: true };
  }
  if (objectMatches.length === 1) {
    return { id: objectMatches[0].id, ambiguous: false };
  }
  // Semantic links are useful only when independently corroborated by the
  // proposal's narrow text or by a source span containing exactly one Job.
  const evidence = proposal.legacyFields?.entityLinks;
  const localSemanticJobs = Array.isArray(evidence)
    ? evidence.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const link = item as { kind?: unknown; entityId?: unknown; matchedSpan?: unknown };
        if (
          link.kind !== 'job' ||
          typeof link.entityId !== 'string' ||
          typeof link.matchedSpan !== 'string' ||
          !phraseOccurs(source, link.matchedSpan) ||
          !context.jobs.some((job) => job.id === link.entityId)
        ) return [];
        return [link.entityId];
      }).filter((id, index, all) => all.indexOf(id) === index)
    : [];

  if (localSemanticJobs.length > 1) return { id: null, ambiguous: true };
  if (sourceMatches.length === 1) {
    return { id: sourceMatches[0].id, ambiguous: false };
  }
  if (sourceMatches.length > 1) return { id: null, ambiguous: true };

  // A semantic-only match is accepted only if its matched span itself is
  // present in the proposal summary or object text. A broad source span alone
  // cannot establish which act the link belongs to.
  if (localSemanticJobs.length === 1) {
    const semanticId = localSemanticJobs[0];
    const narrowText = [summary, objectText].filter(Boolean).join(' ');
    const corroborated = !!narrowText && evidence && Array.isArray(evidence) &&
      evidence.some((item) => {
        if (!item || typeof item !== 'object') return false;
        const link = item as { kind?: unknown; entityId?: unknown; matchedSpan?: unknown };
        return link.kind === 'job' && link.entityId === semanticId &&
          typeof link.matchedSpan === 'string' && phraseOccurs(narrowText, link.matchedSpan);
      });
    if (corroborated) return { id: semanticId, ambiguous: false };
  }

  // A prefilled ID is not evidence. If it is not supported by this proposal's
  // own words, leave it unresolved rather than inheriting stale context.
  return { id: null, ambiguous: false };
}
function nearestScopedPlace(
  rawText: string,
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
): string | null {
  const source = proposal.sourceText?.trim() || proposal.summary.trim();
  const localSource = proposalLocalSource(source, proposal.summary);
  const rawLower = rawText.toLocaleLowerCase();
  const lookupPhrase = [localSource, proposal.summary, source]
    .map((value) => value.trim())
    .find((value) => value && rawLower.includes(value.toLocaleLowerCase()));
  if (!lookupPhrase) return null;
  const proposalStart = rawLower.indexOf(lookupPhrase.toLocaleLowerCase());
  if (proposalStart < 0) return null;

  const sentenceStart = Math.max(
    rawLower.lastIndexOf('.', proposalStart),
    rawLower.lastIndexOf(';', proposalStart),
    rawLower.lastIndexOf('\n', proposalStart),
  ) + 1;
  const matches: Array<{ name: string; index: number }> = [];
  for (const place of context.places) {
    for (const label of [place.name, ...(place.keywords ?? [])]) {
      const needle = label.toLocaleLowerCase();
      if (!needle) continue;
      let index = rawLower.indexOf(needle);
      while (index >= sentenceStart && index < proposalStart) {
        const gap = rawText.slice(index + needle.length, proposalStart);
        const prefix = rawLower.slice(Math.max(sentenceStart, index - 16), index);
        const explicitlyScoped = /\b(?:at|for|on|in|near|from|to)\s+(?:the\s+)?$/i.test(prefix);
        if (
          explicitlyScoped &&
          gap.length <= 24 &&
          !ACTION_BETWEEN_JOB_ANCHOR_RE.test(gap)
        ) {
          matches.push({ name: place.name, index });
        }
        index = rawLower.indexOf(needle, index + needle.length);
      }
    }
  }
  if (!matches.length) return null;
  const latestIndex = Math.max(...matches.map((match) => match.index));
  const names = [...new Set(
    matches.filter((match) => match.index === latestIndex).map((match) => normalize(match.name)),
  )];
  return names.length === 1
    ? matches.find((match) => match.index === latestIndex)?.name ?? null
    : null;
}

function resolvePlace(
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
  rawText: string,
): string | null {
  // A location carried by an upstream semantic projection is not enough:
  // it must be named in this act's own source span.
  const source = proposal.sourceText?.trim() || proposal.summary.trim();
  if (proposal.locationText?.trim() && phraseMatches(source, proposal.locationText)) {
    return proposal.locationText;
  }

  const rawLocalSource = proposalLocalSource(rawText, proposal.summary);
  const rawLocalMatches = context.places.filter((place) =>
    [place.name, ...(place.keywords ?? [])].some((label) => phraseMatches(rawLocalSource, label))
  );
  const rawLocalDistinct = [
    ...new Map(rawLocalMatches.map((place) => [normalize(place.name), place] as const)).values(),
  ];
  if (rawLocalDistinct.length === 1) return rawLocalDistinct[0].name;
  if (rawLocalDistinct.length > 1) return null;

  const matches = context.places.filter((place) =>
    [place.name, ...(place.keywords ?? [])].some((label) => phraseMatches(source, label))
  );
  const distinct = [
    ...new Map(matches.map((place) => [normalize(place.name), place] as const)).values(),
  ];
  if (distinct.length === 1) return distinct[0].name;
  return distinct.length === 0 ? nearestScopedPlace(rawText, proposal, context) : null;
}

const FILLER = new Set([
  'a', 'an', 'and', 'at', 'by', 'for', 'from', 'i', 'me', 'my', 'of', 'on',
  'please', 'remind', 'remember', 'the', 'to', 'tomorrow', 'today', 'tonight',
  'this', 'next', 'about', 'with', 're', 'regarding', 'actually', 'needs', 'need',
  'happen', 'happens',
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

type ExistingTaskMatch = {
  taskId: string | null;
  possibleMatch: CaptureProposalItem['possibleMatch'];
};

function jobsCompatible(jobId: string | null, taskJobId: string | null | undefined): boolean {
  const existingJobId = taskJobId ?? null;
  // Same job is certain. Both absent is allowed only on a very strong text match.
  // One job present and one absent, or two different jobs, is never certain.
  return jobId === existingJobId;
}

function matchForProposal(
  proposal: CaptureProposalItem,
  jobId: string | null,
  context: CaptureGraphContext,
): ExistingTaskMatch {
  const rawLocalSource = proposal.sourceText?.trim() || proposal.summary;
  const localSource = stripCaptureLabelPrefix(rawLocalSource).text || rawLocalSource;
  const evidenceText = stripCaptureLabelPrefix(proposalLocalSource(rawLocalSource, proposal.summary)).text;
  const openTasks = context.tasks.filter((task) => !['done', 'completed', 'closed'].includes(task.status));
  const texts = [stripCaptureLabelPrefix(proposal.summary).text || proposal.summary, localSource, evidenceText];

  const describe = (task: CaptureGraphTask, similarity: number, reason: NonNullable<CaptureProposalItem['possibleMatch']>['reason']) => ({
    taskId: task.id,
    text: task.text,
    similarity: Math.round(similarity * 100) / 100,
    jobId: task.jobId ?? null,
    reason,
  });

  // A prefilled ID is a hint, not evidence. Keep it only when the same open
  // task is still a strong text match with a compatible Job.
  if (proposal.existingTaskId) {
    const prefilled = openTasks.find((task) => task.id === proposal.existingTaskId);
    if (prefilled) {
      const similarity = Math.max(...texts.map((text) => taskSimilarity(text, prefilled.text)));
      const sameText = similarity >= 0.8;
      if (sameText && jobsCompatible(jobId, prefilled.jobId)) {
        return { taskId: prefilled.id, possibleMatch: null };
      }
      return {
        taskId: null,
        possibleMatch: describe(
          prefilled,
          similarity,
          sameText ? 'similar_text_different_job' : 'prefilled_mismatch',
        ),
      };
    }
    // Missing, closed or foreign target: fall through to normal conservative matching.
  }

  const candidates = openTasks
    .map((task) => {
      const similarity = Math.max(...texts.map((text) => taskSimilarity(text, task.text)));
      const sameJob = jobsCompatible(jobId, task.jobId);
      const exactText = normalize(proposal.summary) === normalize(task.text) ||
        normalize(localSource) === normalize(task.text);
      // When the act and the task are on the same Job, an act that names the
      // same object in fewer words ("Albany materials order") is the same work
      // as the fuller existing task ("Finish the materials order for the
      // Albany job"). Require at least two shared meaningful words.
      let contained = false;
      const hasResolvedReference = !!proposal.legacyFields?.referenceResolution;
      if (sameJob && (!!jobId || hasResolvedReference)) {
        contained = texts.some((text) => {
          const actTokens = taskTokens(text);
          const existingTokens = taskTokens(task.text);
          if (!actTokens.size || !existingTokens.size) return false;
          const overlap = [...actTokens].filter((token) => existingTokens.has(token)).length;
          return overlap >= 2 && (overlap === actTokens.size || overlap === existingTokens.size);
        });
      }
      const exactDifferentJob = exactText && !sameJob;
      return {
        task,
        similarity,
        contained,
        sameJob,
        exactText,
        exactDifferentJob,
        score: contained ? 0.9 : similarity + (sameJob && similarity >= 0.8 ? 0.1 : 0),
      };
    });

  const mergeable = candidates
    .filter((candidate) => candidate.sameJob && (candidate.similarity >= 0.8 || candidate.contained))
    .sort((left, right) => right.score - left.score);
  if (mergeable.length > 0) {
    if (mergeable.length > 1 && mergeable[0].score - mergeable[1].score < 0.08) {
      return { taskId: null, possibleMatch: null };
    }
    return { taskId: mergeable[0].task.id, possibleMatch: null };
  }

  // No certain match. Keep the create and show the closest possible match
  // instead of modifying an unrelated existing record.
  const near = candidates
    .filter((candidate) => candidate.exactDifferentJob || candidate.contained || candidate.similarity >= 0.45)
    .sort((left, right) => right.similarity - left.similarity || right.score - left.score);
  if (!near.length) return { taskId: null, possibleMatch: null };
  const best = near[0];
  const bestSame = near.filter((candidate) => Math.abs(candidate.similarity - best.similarity) < 0.001);
  if (bestSame.length > 1) return { taskId: null, possibleMatch: null };
  const differentJob = !best.sameJob;
  return {
    taskId: null,
    possibleMatch: describe(
      best.task,
      best.similarity,
      differentJob ? 'similar_text_different_job' : 'similar_text',
    ),
  };
}

/**
 * Pure, conservative enrichment. It does not fetch, write, reorder, add,
 * remove, or reinterpret proposals. Ambiguity is represented as no link.
 */
export function resolveCaptureProposals(
  input: ResolveCaptureProposalsInput,
): CaptureProposalItem[] {
  const resolvedProposals = input.proposals.map((proposal) => {
    if (proposal.blocked) return { ...proposal };

    const jobMatch = resolveJob(proposal, input.context, input.rawText);
    const focusedJobId =
      !jobMatch.ambiguous &&
      input.context.currentJobId &&
      input.context.jobs.some((job) => job.id === input.context.currentJobId)
        ? input.context.currentJobId
        : null;
    const jobId = jobMatch.id ?? focusedJobId;
    const savedPlace = resolvePlace(proposal, input.context, input.rawText);
    const explicitAddress = proposal.locationText ? isExplicitStreetAddress(proposal.locationText) : false;
    const locationText = explicitAddress ? proposal.locationText : savedPlace;
    const existingMatch = proposal.subtaskParentTaskId
      ? { taskId: null, possibleMatch: null }
      : matchForProposal(proposal, jobId, input.context);
    const existingTaskId = existingMatch.taskId;
    const resolved: CaptureProposalItem = { ...proposal };

    // Replace stale or utterance-wide IDs unless the proposal-local resolver
    // independently validates them. A valid ID in the database is not proof
    // that this particular act belongs to that Job.
    if (jobMatch.ambiguous) {
      resolved.jobId = null;
      resolved.legacyFields = {
        ...(proposal.legacyFields ?? {}),
        jobResolutionAmbiguous: true,
      };
    } else if ((proposal.jobId ?? null) !== jobId) {
      resolved.jobId = jobId;
      if (proposal.legacyFields?.jobResolutionAmbiguous === true) {
        resolved.legacyFields = { ...(proposal.legacyFields ?? {}) };
        delete resolved.legacyFields.jobResolutionAmbiguous;
      }
    }
    if (!proposal.locationText && locationText) resolved.locationText = locationText;
    if (
      !jobId &&
      !resolved.subtaskParentTaskId &&
      !resolved.jobId &&
      resolved.operation === 'create' &&
      resolved.locationText &&
      isExplicitStreetAddress(resolved.locationText)
    ) {
      resolved.legacyFields = {
        ...(resolved.legacyFields ?? {}),
        jobCreationOffer: {
          name: resolved.locationText,
          locationText: resolved.locationText,
          reason: 'no_matching_job',
        },
      };
    }
    if (existingTaskId) {
      resolved.existingTaskId = existingTaskId;
      const existingTask = input.context.tasks.find((task) => task.id === existingTaskId);
      const correctionLead = /^(?:actually|sorry|correction|no,\s*wait)\b/i.test(proposal.sourceText ?? '');
      const savedTitle = existingTask?.text.trim() ?? '';
      const incomingTitle = proposal.summary.trim().replace(/[.?!]+$/, '');
      const weakerTitle = savedTitle.length > incomingTitle.length && (
        correctionLead ||
        savedTitle.toLowerCase().startsWith(incomingTitle.toLowerCase()) ||
        incomingTitle.toLowerCase().includes('needs to happen')
      );
      if (existingTask && weakerTitle) {
        // A correction adds or changes a relationship; it must not replace a
        // complete saved title with a fragment such as "Order needs to happen"
        // or "Get back to Sarah".
        resolved.summary = existingTask.text;
      }
    } else if (proposal.existingTaskId) {
      // A prefilled target that did not pass the conservative check is a new task.
      resolved.existingTaskId = null;
    }
    if (existingMatch.possibleMatch) {
      resolved.possibleMatch = existingMatch.possibleMatch;
    } else if (proposal.possibleMatch) {
      resolved.possibleMatch = proposal.possibleMatch;
    }

    // C4 never invents link semantics. An unresolved update is a create; a
    // pre-existing link operation remains a link for C3's explicit skip path.
    resolved.operation = existingTaskId
      ? 'update'
      : proposal.operation === 'link' ? 'link' : 'create';

    // Developer traceability from original words to resolved fields. Keep
    // no-match creates byte-identical to their input; add trace only when
    // resolution changed a field or the proposal already carries a trace.
    const priorTrace = proposal.legacyFields?.trace && typeof proposal.legacyFields.trace === 'object'
      ? proposal.legacyFields.trace as Record<string, unknown>
      : {};
    const resolvedTrace = {
      jobId: resolved.jobId ?? null,
      locationText: resolved.locationText ?? null,
      existingTaskId: resolved.existingTaskId ?? null,
      possibleMatchTaskId: resolved.possibleMatch?.taskId ?? null,
      surfaceDate: resolved.surfaceDate ?? null,
      dueDate: resolved.dueDate ?? null,
      estimateMins: resolved.estimateMins ?? null,
      timeRole: resolved.timeRole ?? null,
    };
    const changedByResolution =
      (resolved.jobId ?? null) !== (proposal.jobId ?? null) ||
      (resolved.locationText ?? null) !== (proposal.locationText ?? null) ||
      (resolved.existingTaskId ?? null) !== (proposal.existingTaskId ?? null) ||
      (resolved.possibleMatch?.taskId ?? null) !== (proposal.possibleMatch?.taskId ?? null) ||
      (resolved.surfaceDate ?? null) !== (proposal.surfaceDate ?? null) ||
      (resolved.dueDate ?? null) !== (proposal.dueDate ?? null) ||
      (resolved.estimateMins ?? null) !== (proposal.estimateMins ?? null) ||
      (resolved.timeRole ?? null) !== (proposal.timeRole ?? null);
    if (changedByResolution || Object.keys(priorTrace).length > 0) {
      resolved.legacyFields = {
        ...(resolved.legacyFields ?? {}),
        trace: {
          ...priorTrace,
          sourceSpan: proposal.sourceText ?? null,
          resolved: resolvedTrace,
        },
      };
    }

    return resolved;
  });
  return applyCrossMessageUnderstanding({
    proposals: resolvedProposals,
    context: input.context,
    rawText: input.rawText,
  });
}
