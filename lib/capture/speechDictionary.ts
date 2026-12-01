export type CaptureSpeechCorrectionEntry = {
  source_token: string;
  target_token: string;
};

export type AcceptedCaptureEvidence = {
  summary: string;
  sourceText?: string | null;
};

function normalizeToken(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function words(value: string): string[] {
  return value.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
}

export function buildCaptureSpeechCorrectionMap(
  entries: CaptureSpeechCorrectionEntry[],
  workspaceLexicon: string[],
): Record<string, string> {
  const knownTokens = new Set(workspaceLexicon.flatMap((term) => words(term).map(normalizeToken)));
  const targets = new Map<string, Map<string, string>>();
  for (const entry of entries) {
    const source = normalizeToken(entry.source_token);
    const target = entry.target_token.trim();
    const normalizedTarget = normalizeToken(target);
    if (source.length < 4 || normalizedTarget.length < 4 || source === normalizedTarget || !knownTokens.has(normalizedTarget)) continue;
    const values = targets.get(source) ?? new Map<string, string>();
    values.set(normalizedTarget, values.get(normalizedTarget) ?? target);
    targets.set(source, values);
  }
  return Object.fromEntries(
    [...targets.entries()].filter(([, values]) => values.size === 1)
      .map(([source, values]) => [source, [...values.values()][0]]),
  );
}

/** Promote only after the user accepts a proposal containing the corrected workspace term. */
export function promoteAcceptedCaptureCorrections(
  corrections: Record<string, string>,
  accepted: AcceptedCaptureEvidence[],
  workspaceLexicon: string[],
): CaptureSpeechCorrectionEntry[] {
  const knownTokens = new Set(workspaceLexicon.flatMap((term) => words(term).map(normalizeToken)));
  const acceptedTokens = new Set(accepted.flatMap((proposal) =>
    words(proposal.summary + ' ' + (proposal.sourceText ?? '')).map(normalizeToken)
  ));

  return Object.entries(corrections).flatMap(([source, target]) => {
    const sourceToken = normalizeToken(source);
    const targetToken = target.trim();
    const normalizedTarget = normalizeToken(targetToken);
    if (
      sourceToken.length < 4 ||
      normalizedTarget.length < 4 ||
      sourceToken === normalizedTarget ||
      !knownTokens.has(normalizedTarget) ||
      !acceptedTokens.has(normalizedTarget)
    ) return [];
    return [{ source_token: sourceToken, target_token: targetToken }];
  }).filter((entry, index, all) =>
    all.findIndex((candidate) =>
      candidate.source_token === entry.source_token &&
      normalizeToken(candidate.target_token) === normalizeToken(entry.target_token)
    ) === index
  );
}
