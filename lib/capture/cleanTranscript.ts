/**
 * Deterministic, evidence-preserving cleanup for Capture speech.
 * This is not a paraphraser: it removes disfluency, resolves explicit
 * self-corrections, and normalizes only unique workspace lexicon matches.
 */
function normalizeLexiconWord(word: string): string {
  return word.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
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

type LexiconEntry = { original: string; tokens: string[] };

function lexiconEntries(lexicon: string[]): LexiconEntry[] {
  const seen = new Set<string>();
  return lexicon.flatMap((original) => {
    const tokens = original.trim().split(/\s+/).map(normalizeLexiconWord).filter(Boolean);
    const key = tokens.join(' ');
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ original: original.trim(), tokens }];
  });
}

/** Correct a complete contiguous workspace name only when the fuzzy match is unique. */
export function normalizeCaptureWorkspaceLexicon(text: string, lexicon: string[]): string {
  const entries = lexiconEntries(lexicon);
  const matches = [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)];
  if (!entries.length || !matches.length) return text;
  const replacements: Array<{ start: number; end: number; value: string }> = [];

  for (let index = 0; index < matches.length; index++) {
    const exactEntry = entries.some((entry) => entry.tokens.length + index <= matches.length &&
      matches.slice(index, index + entry.tokens.length).every((match, offset) => normalizeLexiconWord(match[0]) === entry.tokens[offset]));
    if (exactEntry) continue;
    const candidates = entries.filter((entry) => {
      if (entry.tokens.length + index > matches.length) return false;
      const spoken = matches.slice(index, index + entry.tokens.length).map((m) => normalizeLexiconWord(m[0]));
      if (spoken.some((word, offset) => {
        const target = entry.tokens[offset];
        if (word === target) return false;
        if (Math.min(word.length, target.length) < 3) return true;
        if (!editDistanceAtMostOne(word, target)) return true;
        return Math.min(word.length, target.length) / Math.max(word.length, target.length) < 0.88;
      })) return false;
      return entry.tokens.some((token) => token.length >= 5) && spoken.some((word, offset) => word !== entry.tokens[offset]);
    });
    if (candidates.length !== 1) continue;
    const entry = candidates[0];
    const span = matches.slice(index, index + entry.tokens.length);
    const start = span[0].index ?? 0;
    const end = (span[span.length - 1].index ?? 0) + span[span.length - 1][0].length;
    const spoken = text.slice(start, end);
    const replacement = spoken[0] === spoken[0].toUpperCase()
      ? entry.original[0].toUpperCase() + entry.original.slice(1)
      : entry.original;
    replacements.push({ start, end, value: replacement });
    index += entry.tokens.length - 1;
  }
  return replacements.sort((a, b) => b.start - a.start).reduce(
    (value, item) => value.slice(0, item.start) + item.value + value.slice(item.end), text,
  );
}

const TEMPORAL_ATOM = String.raw`(?:today|tomorrow|tonight|yesterday|(?:next|this)\s+week|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:morning|afternoon|evening))?|(?:this\s+)?(?:morning|afternoon|evening)|after\s+smoko|at\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))`;

/** Prefer the replacement after an explicit spoken correction marker. */
export function applyCaptureSpokenCorrections(input: string): string {
  const temporalCorrection = new RegExp(
    String.raw`\b(${TEMPORAL_ATOM})(?:\s*(?:…|\.{3,}|[,;:.!?—-])\s*|\s+)(?:actually|i\s+mean|sorry|no(?:\s+sorry)?|rather)\s*,?\s+(${TEMPORAL_ATOM}(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))?)(?=\b|[,.!?;:]|$)`,
    'gi',
  );
  let text = input.replace(temporalCorrection, '$2');
  // A pronoun-based no-wait correction revises the preceding call's date.
  // Collapse it before clause compilation so the corrected date stays on the
  // merchant call and does not contaminate the following invoice act.
  const noWaitDateCorrection = new RegExp(
    String.raw`(?:\s+${TEMPORAL_ATOM})?(?:\s*[,;:.!?…—-]\s*|\s+)no,?\s+wait(?:\s*[,;:]?\s*)(?:(?:call|email|message|text)\s+(?:them|him|her|it)\s+)?(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today)(?:\s*[,;:]?\s*not\s+today)?\b`,
    'gi',
  );
  text = text.replace(noWaitDateCorrection, ' $1');
  // Explicitly scratch a speculative act when the speaker immediately restates
  // it as definite; the corrected positive span becomes the compiler input.
  const scratchMaybe = /\bmaybe\s+(.{1,120}?)\s+(?:later\s+)?if\s+there['’]s\s+time\s*[,;:]?\s*(?:um\s+)?(?:actually\s+)?scratch\s+the\s+maybe\s*[,;:—-]?\s*definitely\s+(.+?)(?=\s+(?:then(?:\s+also)?|no\s+wait|while\s+i(?:'m| am)\s+on\s+(?:the\s+)?tools)\b|[.!?…]|$)/gi;
  text = text.replace(scratchMaybe, (_full, _tentative, corrected) =>
    String(corrected).trim().replace(/^definitely\s+/i, '')
  );
  // ASR occasionally repeats an action lead: 'remind ping Ben'. Keep the
  // executable verb once; do not touch the meaningful 'remind me to ping' form.
  text = text.replace(/\bremind\s+(?=(?:ping|call|email|message|text)\b)/gi, '');
  text = text.replace(
    /\b([A-Z][\p{L}'’-]{2,})(?:\s*[,;:.!?…—-]\s*|\s+)(?:actually|i mean|sorry|no,?\s+i mean)\s+([A-Z][\p{L}'’-]{2,})\b/gu,
    '$2',
  );
  return text;
}

const SPOKEN_CLOCK_NUMBERS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6',
  seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
};

/** Convert unambiguous spoken hour + meridiem forms; leave ambiguous clocks literal. */
export function normalizeCaptureSpokenTimes(input: string): string {
  return input.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(a\.?m\.?|p\.?m\.?)(?=\s|[,.!?;:]|$)/gi,
    (_match, hour: string, meridiem: string) => `${SPOKEN_CLOCK_NUMBERS[hour.toLowerCase()]} ${meridiem.replace(/\./g, '').toLowerCase()}`,
  );
}

/** Remove only common hesitations; retain discourse and dependency cues. */
export function cleanCaptureTranscript(input: string, lexicon: string[] = []): string {
  if (!input.trim()) return '';
  let text = input.normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  text = applyCaptureSpokenCorrections(text);
  text = normalizeCaptureSpokenTimes(text);
  text = text.replace(/(?:[,;][ \t]*)you know(?=[,;][ \t]|$)/gi, ' ');
  text = text.replace(/\b(?:um+|uh+|erm+|er+)\b[,;:]?/gi, ' ');
  text = text.replace(/[ \t]+([,;:.!?])/g, '$1')
    .replace(/([,;:])[ \t]*([,;:])/g, '$2')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  text = normalizeCaptureWorkspaceLexicon(text, lexicon);
  if (text && !/[.!?]$/.test(text)) text += '.';
  return text;
}

/** Levenshtein distance with an early exit once `max` is exceeded. */
function boundedEditDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const value = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      row.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    previous = row;
  }
  return previous[b.length];
}

export function learnCaptureSpeechCorrection(
  previousText: string, correctedText: string, lexicon: string[],
  options?: { requireTypoShape?: boolean },
): { source: string; target: string } | null {
  const tokens = (value: string) => value.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
  const before = tokens(previousText), after = tokens(correctedText);
  if (!before.length || before.length !== after.length) return null;
  const changes = before.flatMap((word, index) =>
    word.toLocaleLowerCase() === after[index].toLocaleLowerCase()
      ? [] : [{ source: normalizeLexiconWord(word), target: after[index] }]
  );
  if (changes.length !== 1) return null;
  const change = changes[0];
  if (change.source.length < 4 || normalizeLexiconWord(change.target).length < 4) return null;
  const known = new Set(lexicon.flatMap((entry) =>
    entry.split(/[^\p{L}\p{N}]+/u).map(normalizeLexiconWord)
  ));
  const normalizedTarget = normalizeLexiconWord(change.target);
  if (!known.has(normalizedTarget)) return null;
  // A typed edit can be ordinary rewording. Learn it only when the changed
  // token is close enough to be a spelling correction of a known term.
  if (options?.requireTypoShape) {
    const distance = boundedEditDistance(
      normalizeLexiconWord(change.source),
      normalizedTarget,
      2,
    );
    if (distance === 0 || distance > 2) return null;
  }
  return change;
}

export function applyCaptureSpeechCorrections(text: string, corrections: Record<string, string>): string {
  return text.replace(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu, (word) => {
    const replacement = corrections[normalizeLexiconWord(word)];
    if (!replacement) return word;
    return word[0] === word[0].toUpperCase()
      ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
  });
}
