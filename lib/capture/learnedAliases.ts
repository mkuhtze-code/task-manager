/**
 * Learned aliases for people, jobs and places.
 *
 * A name correction is stored on the personal language model, so the same
 * evidence reaches typed capture, speech capture and (through the existing
 * mirror) server capture. Nothing is stored until the person accepts a card.
 */
import type { PersonalLanguageModel } from '@/lib/speech/types';
import { ACTION_VERBS } from '@/lib/speech/verbs';

export type LearnedAliasKind = 'word' | 'name' | 'job' | 'place' | 'time';

const DETERMINERS = new Set(['the', 'a', 'an']);

function key(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

/** Add or strengthen one alias. The newest canonical spelling wins. */
export function learnNameAlias(
  model: PersonalLanguageModel,
  input: { spoken: string; canonical: string; kind?: LearnedAliasKind },
): PersonalLanguageModel {
  const spoken = input.spoken.trim();
  const canonical = input.canonical.trim();
  if (!spoken || !canonical || key(spoken) === key(canonical)) return model;

  const spokenKey = key(spoken);
  const existing = model.nameAliases.find((alias) => key(alias.spoken) === spokenKey);
  const nameAliases = existing
    ? model.nameAliases.map((alias) =>
        key(alias.spoken) === spokenKey
          ? {
              ...alias,
              canonical,
              kind: input.kind ?? alias.kind ?? 'name',
              evidenceCount: alias.evidenceCount + 1,
            }
          : alias,
      )
    : [
        ...model.nameAliases,
        {
          spoken,
          canonical,
          kind: input.kind ?? 'name',
          evidenceCount: 1,
        },
      ];

  return { ...model, nameAliases, updatedAt: new Date().toISOString() };
}

/** Remove one alias by its spoken form. */
export function removeNameAlias(
  model: PersonalLanguageModel,
  spoken: string,
): PersonalLanguageModel {
  const spokenKey = key(spoken);
  return {
    ...model,
    nameAliases: model.nameAliases.filter((alias) => key(alias.spoken) !== spokenKey),
    updatedAt: new Date().toISOString(),
  };
}

/** Remove one vocabulary rule by its spoken form. */
export function removeVocabularyEntry(
  model: PersonalLanguageModel,
  spoken: string,
): PersonalLanguageModel {
  const spokenKey = key(spoken);
  return {
    ...model,
    vocabulary: model.vocabulary.filter((entry) => key(entry.spoken) !== spokenKey),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * The one word in a card that the chosen job does not already contain.
 *
 * "Call about Hendo" with job "Henderson 2451" gives "Hendo". A card with no
 * such word, or with several, teaches nothing: the learner never guesses.
 */
export function jobAliasCandidate(input: {
  sourceText: string;
  jobName: string;
  jobClient?: string | null;
}): string | null {
  const known = new Set(
    `${input.jobName} ${input.jobClient ?? ''}`
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [],
  );
  const verbs = new Set(ACTION_VERBS.map((verb) => verb.toLocaleLowerCase()));
  // The first word is capitalised by grammar, not because it is a name.
  const body = input.sourceText.replace(/^\s*\S+\s*/, ' ');
  const tokens = body.match(/[\p{L}\p{N}'’-]+/gu) ?? [];
  const words = [...new Set(body.match(/\b\p{Lu}[\p{L}'’-]{2,}\b/gu) ?? [])]
    .filter((word) => {
      const lower = word.toLocaleLowerCase();
      if (known.has(lower) || verbs.has(lower)) return false;
      // A nickname is used bare: "Call about Hendo". A word after a
      // determiner describes something else ("the Kilmore leak"), so it is a
      // place or a detail, not a name for the job. The learner never guesses.
      const at = tokens.findIndex((token) => token.toLocaleLowerCase() === lower);
      const previous = at > 0 ? tokens[at - 1].toLocaleLowerCase() : '';
      return !DETERMINERS.has(previous);
    });
  return words.length === 1 ? words[0] : null;
}
