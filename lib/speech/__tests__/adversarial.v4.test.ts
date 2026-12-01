/**
 * Capture safety regression over the current, versioned intelligence corpus.
 *
 * The retired 530-case V4 JSON corpus is not present in this repository.
 * Current development examples live in data/intelligence-corpus/examples;
 * their draft semantic labels are diagnostic only, never treated as gold.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { processCaptureSpeech } from '../captureAdapter';

type CorpusRecord = {
  id: string;
  utterance: string;
  split: 'development' | 'validation' | 'held_out';
};

function loadDevelopmentCorpus(): CorpusRecord[] {
  const directory = join(process.cwd(), 'data/intelligence-corpus/examples');
  const files = readdirSync(directory).filter((file) => file.endsWith('.jsonl')).sort();
  return files.flatMap((file) =>
    readFileSync(join(directory, file), 'utf8')
      .split(/\\r?\\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, index) => {
        try {
          return JSON.parse(line) as CorpusRecord;
        } catch (error) {
          throw new Error(`${file}:${index + 1}: invalid JSON: ${String(error)}`);
        }
      }),
  ).filter((record) => record.split === 'development');
}

const corpus = loadDevelopmentCorpus();

describe('Capture safety — current development intelligence corpus', () => {
  it('loads every development example with unique identity and non-empty evidence', () => {
    expect(corpus.length).toBeGreaterThan(0);
    expect(new Set(corpus.map((record) => record.id)).size).toBe(corpus.length);
    expect(corpus.every((record) => record.utterance.trim().length > 0)).toBe(true);
  });

  it('never authorizes mutation without the explicit Capture review boundary', () => {
    const unsafe = corpus.flatMap((record) => {
      const result = processCaptureSpeech({ text: record.utterance, todayIso: '2026-10-09' });
      return result.wouldMutateWithoutConfirm
        ? [`${record.id}: ${record.utterance.slice(0, 100)}`]
        : [];
    });
    expect(unsafe, JSON.stringify(unsafe, null, 2)).toEqual([]);
  });
});
