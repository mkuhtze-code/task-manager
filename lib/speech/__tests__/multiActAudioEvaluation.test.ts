import { describe, expect, it, vi } from 'vitest';
import {
  MULTI_ACT_AUDIO_MANIFEST_FORMAT,
  evaluateMultiActAudio,
  parseMultiActAudioManifest,
  type MultiActAudioFixture,
} from '../multiActAudioEvaluation';

const TODAY = '2026-10-25';

const threeActDump =
  'Draft the site induction checklist for Riverside Block B about 25 minutes. ' +
  'Email the engineer the revised pour sequence. ' +
  'Buy cable ties and a pack of markers before Friday.';

function fixture(overrides: Partial<MultiActAudioFixture> = {}): MultiActAudioFixture {
  return {
    id: 'riverside-dump',
    audioPath: 'fixtures/audio/riverside-dump.webm',
    todayIso: TODAY,
    expected: { minActs: 3, maxActs: 3, actionVerbs: ['draft', 'email', 'buy'] },
    ...overrides,
  };
}

describe('multi-act audio evaluation', () => {
  it('reports no fixtures as unverified, never as a pass', async () => {
    const readAudio = vi.fn();
    const transcribe = vi.fn();

    const report = await evaluateMultiActAudio({ fixtures: [], readAudio, transcribe });

    expect(report.status).toBe('unverified_no_fixtures');
    expect(report.verified).toBe(false);
    expect(report.fixtures).toEqual([]);
    expect(report.reasons[0]).toContain('no_audio_fixtures');
    expect(readAudio).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('marks an unreadable recording unverified and does not transcribe it', async () => {
    const transcribe = vi.fn(() => threeActDump);

    const report = await evaluateMultiActAudio({
      fixtures: [fixture()],
      readAudio: () => {
        throw new Error('ENOENT');
      },
      transcribe,
    });

    expect(report.status).toBe('unverified_missing_audio');
    expect(report.verified).toBe(false);
    expect(report.fixtures[0]).toMatchObject({
      fixtureId: 'riverside-dump',
      status: 'unverified',
      verified: false,
      actCount: null,
      actionVerbs: [],
    });
    expect(report.fixtures[0].reasons[0]).toContain('audio_unreadable');
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('reports a null audio read as missing, not as an empty pass', async () => {
    const report = await evaluateMultiActAudio({
      fixtures: [fixture()],
      readAudio: () => null,
      transcribe: () => threeActDump,
    });

    expect(report.status).toBe('unverified_missing_audio');
    expect(report.verified).toBe(false);
    expect(report.fixtures[0].reasons[0]).toContain('audio_missing');
  });

  it('verifies act count and verbs only after a real transcript reaches the pipeline', async () => {
    const transcribe = vi.fn(() => threeActDump);

    const report = await evaluateMultiActAudio({
      fixtures: [fixture()],
      readAudio: () => new Uint8Array([1, 2, 3]),
      transcribe,
    });

    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(report.status).toBe('evaluated');
    expect(report.verified).toBe(true);
    expect(report.reasons).toEqual([]);
    expect(report.fixtures[0]).toMatchObject({
      status: 'evaluated',
      verified: true,
      actCount: 3,
      actionVerbs: ['draft', 'email', 'buy'],
    });
  });

  it('evaluates an under-split transcript and fails it with an explicit reason', async () => {
    const report = await evaluateMultiActAudio({
      fixtures: [fixture()],
      readAudio: () => new Uint8Array([1, 2, 3]),
      transcribe: () => 'Call Ben tomorrow.',
    });

    expect(report.status).toBe('evaluated');
    expect(report.verified).toBe(false);
    expect(report.fixtures[0].status).toBe('evaluated');
    expect(report.fixtures[0].verified).toBe(false);
    expect(report.fixtures[0].actCount).toBe(1);
    expect(report.fixtures[0].reasons[0]).toContain('act_count_below_min');
    expect(report.reasons[0]).toContain('did not meet expectations');
  });

  it('does not verify when transcription fails or returns nothing', async () => {
    const failed = await evaluateMultiActAudio({
      fixtures: [fixture()],
      readAudio: () => new Uint8Array([1]),
      transcribe: () => {
        throw new Error('upstream 502');
      },
    });
    expect(failed.fixtures[0].status).toBe('unverified');
    expect(failed.fixtures[0].reasons[0]).toContain('transcription_failed');
    expect(failed.verified).toBe(false);

    const empty = await evaluateMultiActAudio({
      fixtures: [fixture()],
      readAudio: () => new Uint8Array([1]),
      transcribe: () => '   ',
    });
    expect(empty.fixtures[0].status).toBe('unverified');
    expect(empty.fixtures[0].reasons[0]).toContain('empty_transcript');
    expect(empty.verified).toBe(false);
  });

  it('keeps one unverified fixture from turning the report green', async () => {
    const report = await evaluateMultiActAudio({
      fixtures: [
        fixture(),
        fixture({ id: 'missing', audioPath: 'fixtures/audio/missing.webm' }),
      ],
      readAudio: (path) => {
        if (path.includes('missing')) return null;
        return new Uint8Array([1]);
      },
      transcribe: () => threeActDump,
    });

    expect(report.status).toBe('unverified_missing_audio');
    expect(report.verified).toBe(false);
    expect(report.fixtures.map((result) => result.status)).toEqual([
      'evaluated',
      'unverified',
    ]);
  });
});

describe('multi-act audio manifest', () => {
  it('parses a valid manifest', () => {
    const parsed = parseMultiActAudioManifest({
      format: MULTI_ACT_AUDIO_MANIFEST_FORMAT,
      fixtures: [
        {
          id: 'riverside-dump',
          audioPath: 'fixtures/audio/riverside-dump.webm',
          todayIso: TODAY,
          expected: {
            minActs: 3,
            maxActs: 3,
            actionVerbs: ['draft', 'email', 'buy'],
          },
        },
      ],
    });

    expect(parsed.errors).toEqual([]);
    expect(parsed.fixtures).toHaveLength(1);
    expect(parsed.fixtures[0].expected.actionVerbs).toEqual(['draft', 'email', 'buy']);
  });

  it('reports bad fields without throwing and without returning a partial fixture', () => {
    const parsed = parseMultiActAudioManifest({
      format: MULTI_ACT_AUDIO_MANIFEST_FORMAT,
      fixtures: [
        { id: '', audioPath: '', expected: { minActs: 3 } },
        { id: 'bad-max', audioPath: 'a.webm', expected: { minActs: 3, maxActs: 1 } },
        { id: 'ok', audioPath: 'b.webm', expected: { minActs: 1 } },
      ],
    });

    expect(parsed.fixtures.map((entry) => entry.id)).toEqual(['ok']);
    expect(parsed.errors).toEqual(
      expect.arrayContaining([
        'fixtures[0].id: expected a non-empty string',
        'fixtures[0].audioPath: expected a non-empty string',
        'fixtures[1].expected.maxActs: expected an integer >= minActs',
      ]),
    );
  });

  it('rejects a non-object or wrong-format manifest', () => {
    expect(parseMultiActAudioManifest(null).errors).toEqual(['manifest: expected an object']);
    expect(parseMultiActAudioManifest([]).errors).toEqual(['manifest: expected an object']);
    expect(parseMultiActAudioManifest({ fixtures: [] }).errors[0]).toContain(
      'manifest.format',
    );
  });
});
