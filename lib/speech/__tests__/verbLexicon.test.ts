import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ACTION_LEAD_RE,
  ACTION_VERB_RE,
  ACTION_VERBS,
} from '@/lib/speech/verbs';

describe('shared action lexicon', () => {
  it('matches every declared verb, including two-word verbs', () => {
    for (const verb of ACTION_VERBS) {
      expect(ACTION_VERB_RE.test(verb), verb).toBe(true);
    }
  });

  it('matches a verb after a polite lead only in action position', () => {
    expect(ACTION_LEAD_RE.test('call Ben')).toBe(true);
    expect(ACTION_LEAD_RE.test('the order was wrong')).toBe(false);
    expect(ACTION_LEAD_RE.test('order the brackets')).toBe(true);
  });

  it('keeps the authority files on the shared source', () => {
    const compose = readFileSync('lib/speech/semantic/compose.ts', 'utf8');
    const grammar = readFileSync('lib/engine/semanticGrammar.ts', 'utf8');
    const interpret = readFileSync('lib/speech/interpret.ts', 'utf8');
    const capture = readFileSync('lib/capture/interpret.ts', 'utf8');
    const multiClause = readFileSync('lib/speech/multiClause.ts', 'utf8');

    for (const source of [compose, grammar, interpret, capture, multiClause]) {
      expect(source).toMatch(/from ['"][^'"]*verbs['"]/);
    }
    expect(compose).not.toContain('const ACTION_VERB_RE =');
    expect(grammar).not.toContain('const ACTIONS=');
    expect(interpret).not.toContain('re: /\\b(?:call|ring|phone');
    expect(capture).toContain('ACTION_VERB_SOURCE_INNER');
    expect(multiClause).not.toContain('const ACTION_VERBS =');
  });
});
