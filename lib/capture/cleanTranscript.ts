/**
 * Conservative, deterministic cleanup for speech-origin Capture dumps.
 * This is transcript hygiene, not a paraphraser: action wording, order,
 * conjunctions and situational language remain literal for interpretCapture.
 */
function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else { i += 1; j += 1; }
  }
  if (i < a.length || j < b.length) edits += 1;
  return edits <= 1;
}

function normalizeLexiconWord(word: string): string {
  return word.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function biasToLexicon(text: string, lexicon: string[]): string {
  const words = [...new Set(lexicon.flatMap((entry) =>
    entry.split(/[^\p{L}\p{N}]+/u).map(normalizeLexiconWord).filter((word) => word.length >= 6)
  ))];
  if (!words.length) return text;
  return text.replace(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu, (spoken) => {
    const normalized = normalizeLexiconWord(spoken);
    if (normalized.length < 6 || words.includes(normalized)) return spoken;
    const candidates = words.filter((candidate) => editDistanceAtMostOne(normalized, candidate));
    if (candidates.length !== 1) return spoken;
    const replacement = candidates[0];
    // Require a high similarity ratio; never guess between competing names.
    if (Math.min(normalized.length, replacement.length) / Math.max(normalized.length, replacement.length) < 0.88) return spoken;
    return spoken[0] === spoken[0].toUpperCase()
      ? replacement[0].toUpperCase() + replacement.slice(1)
      : replacement;
  });
}

/** Remove only common spoken hesitations; do not remove discourse/action words. */
export function cleanCaptureTranscript(input: string, lexicon: string[] = []): string {
  if (!input.trim()) return '';
  let text = input.normalize('NFKC').replace(/\s+/g, ' ').trim();

  // Explicit self-correction: retain the corrected temporal anchor.
  const temporal = '(?:today|tomorrow|tonight|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|this week)';
  const correction = new RegExp('\\b' + '(' + temporal + ')' + '(?:\\s*[,;:.!?…—-]\\s*)?(?:actually|i mean|sorry|no)(?:\\s*[,;:]\\s*)?\\s+(' + temporal + ')\\b', 'gi');
  text = text.replace(correction, '$2');

  // "You know" is removed only when clearly parenthetical/discourse-marked.
  text = text.replace(/(?:^|[,;]\s*)you know(?=[,;]\s|$)/gi, ' ');
  text = text.replace(/\b(?:um+|uh+|erm+|er+)\b[,;:]?/gi, ' ');
  text = text.replace(/\s+([,;:.!?])/g, '$1')
    .replace(/([,;:])\s*([,;:])/g, '$2')
    .replace(/\s{2,}/g, ' ')
    .trim();

  text = biasToLexicon(text, lexicon);
  // Preserve sentence/list separators and add only terminal punctuation when
  // the recognizer supplied none. The compiler consumes the same literal text.
  if (text && !/[.!?]$/.test(text)) text += '.';
  return text;
}


/**
 * Learn only a single-token user correction whose replacement is a known
 * workspace entity/alias. This stays in memory for the current Capture session.
 */
export function learnCaptureSpeechCorrection(
  previousText: string,
  correctedText: string,
  lexicon: string[],
): { source: string; target: string } | null {
  const tokens = (value: string) => value.match(/[\\p{L}\\p{N}][\\p{L}\\p{N}'’-]*/gu) ?? [];
  const before = tokens(previousText);
  const after = tokens(correctedText);
  if (!before.length || before.length !== after.length) return null;
  const changes = before.flatMap((word, index) =>
    word.toLocaleLowerCase() === after[index].toLocaleLowerCase()
      ? []
      : [{ source: normalizeLexiconWord(word), target: after[index] }]
  );
  if (changes.length !== 1) return null;
  const change = changes[0];
  if (change.source.length < 4 || normalizeLexiconWord(change.target).length < 4) return null;
  const known = new Set(lexicon.flatMap((entry) =>
    entry.split(/[^\\p{L}\\p{N}]+/u).map(normalizeLexiconWord)
  ));
  if (!known.has(normalizeLexiconWord(change.target))) return null;
  return change;
}

export function applyCaptureSpeechCorrections(
  text: string,
  corrections: Record<string, string>,
): string {
  return text.replace(/[\\p{L}\\p{N}][\\p{L}\\p{N}'’-]*/gu, (word) => {
    const replacement = corrections[normalizeLexiconWord(word)];
    if (!replacement) return word;
    return word[0] === word[0].toUpperCase()
      ? replacement[0].toUpperCase() + replacement.slice(1)
      : replacement;
  });
}
