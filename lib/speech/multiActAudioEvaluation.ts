/**
 * Multi-act audio evaluation harness.
 *
 * It answers one question honestly: did a real recording, through a real
 * transcription step, still split into the acts a person actually said?
 *
 * Rules:
 *   - the audio and the transcriber are both injected. This module never
 *     pretends it heard something;
 *   - a missing file, a failed read, a failed transcription or an empty
 *     transcript is `unverified`, never a pass;
 *   - an empty fixture list is `unverified_no_fixtures`, never a green run;
 *   - `verified` is only true when every fixture was evaluated against a real
 *     transcript and met its expectations.
 *
 * Text-only suites cannot replace this. They prove the language layer; they
 * do not prove the microphone-to-acts path.
 */

import { processCaptureSpeech } from './captureAdapter';

export type MultiActAudioExpected = {
  minActs: number;
  maxActs?: number;
  /** Verbs in spoken order, compared case-insensitively. */
  actionVerbs?: string[];
  mustNotCreate?: boolean;
};

export type MultiActAudioFixture = {
  id: string;
  audioPath: string;
  language?: string | null;
  todayIso?: string;
  expected: MultiActAudioExpected;
};

export type MultiActAudioResult = {
  fixtureId: string;
  status: 'evaluated' | 'unverified';
  /** True only when the transcript was evaluated and met every expectation. */
  verified: boolean;
  reasons: string[];
  actCount: number | null;
  actionVerbs: string[];
};

export type MultiActAudioReport = {
  status: 'evaluated' | 'unverified_no_fixtures' | 'unverified_missing_audio';
  verified: boolean;
  fixtures: MultiActAudioResult[];
  reasons: string[];
};

export type MultiActAudioParams = {
  fixtures: readonly MultiActAudioFixture[];
  /** Reads the recording. Throw or return null when it is not available. */
  readAudio: (path: string) => Promise<unknown> | unknown;
  /**
   * Transcribes the recording. Must be a real STT call in production; the
   * harness does not supply a transcript and does not fall back to text.
   */
  transcribe: (
    audio: unknown,
    fixture: MultiActAudioFixture,
  ) => Promise<string> | string;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normaliseVerb(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Compare the actions the deterministic pipeline proposed with what the
 * speaker said. This is an observation, not a pass/fail shortcut.
 */
function checkExpectations(
  fixture: MultiActAudioFixture,
  actCount: number,
  actionVerbs: string[],
  mustNotCreateTask: boolean,
): string[] {
  const reasons: string[] = [];
  const expected = fixture.expected;

  if (actCount < expected.minActs) {
    reasons.push(`act_count_below_min: got ${actCount}, expected at least ${expected.minActs}`);
  }
  if (expected.maxActs != null && actCount > expected.maxActs) {
    reasons.push(`act_count_above_max: got ${actCount}, expected at most ${expected.maxActs}`);
  }

  if (expected.actionVerbs && expected.actionVerbs.length > 0) {
    const want = expected.actionVerbs.map((verb) => verb.trim().toLowerCase());
    const got = actionVerbs.slice(0, want.length);
    if (got.length !== want.length || got.some((verb, index) => verb !== want[index])) {
      reasons.push(
        `action_verbs_mismatch: expected [${want.join(', ')}], got [${actionVerbs.join(', ')}]`,
      );
    }
  }

  if (expected.mustNotCreate === true && !mustNotCreateTask) {
    reasons.push('must_not_create_violated: pipeline would allow a create');
  }

  return reasons;
}

export async function evaluateMultiActAudio(
  params: MultiActAudioParams,
): Promise<MultiActAudioReport> {
  if (params.fixtures.length === 0) {
    return {
      status: 'unverified_no_fixtures',
      verified: false,
      fixtures: [],
      reasons: ['no_audio_fixtures: multi-act audio path is unverified'],
    };
  }

  const results: MultiActAudioResult[] = [];

  for (const fixture of params.fixtures) {
    let audio: unknown;
    try {
      audio = await params.readAudio(fixture.audioPath);
    } catch (error) {
      results.push({
        fixtureId: fixture.id,
        status: 'unverified',
        verified: false,
        reasons: [`audio_unreadable: ${errorMessage(error)}`],
        actCount: null,
        actionVerbs: [],
      });
      continue;
    }

    if (audio == null) {
      results.push({
        fixtureId: fixture.id,
        status: 'unverified',
        verified: false,
        reasons: ['audio_missing: readAudio returned nothing'],
        actCount: null,
        actionVerbs: [],
      });
      continue;
    }

    let transcript = '';
    try {
      transcript = (await params.transcribe(audio, fixture)).trim();
    } catch (error) {
      results.push({
        fixtureId: fixture.id,
        status: 'unverified',
        verified: false,
        reasons: [`transcription_failed: ${errorMessage(error)}`],
        actCount: null,
        actionVerbs: [],
      });
      continue;
    }

    if (!transcript) {
      results.push({
        fixtureId: fixture.id,
        status: 'unverified',
        verified: false,
        reasons: ['empty_transcript: no speech reached the pipeline'],
        actCount: null,
        actionVerbs: [],
      });
      continue;
    }

    const result = processCaptureSpeech({
      text: transcript,
      todayIso: fixture.todayIso,
    });
    const actCount = result.proposals.length;
    const actionVerbs = result.proposals
      .map((proposal) => normaliseVerb(proposal.actionVerb))
      .filter((verb): verb is string => verb != null);
    const reasons = checkExpectations(
      fixture,
      actCount,
      actionVerbs,
      result.mustNotCreateTask,
    );

    results.push({
      fixtureId: fixture.id,
      status: 'evaluated',
      verified: reasons.length === 0,
      reasons,
      actCount,
      actionVerbs,
    });
  }

  const unverified = results.filter((result) => result.status === 'unverified');
  const reportReasons: string[] = [];
  if (unverified.length > 0) {
    reportReasons.push(
      `${unverified.length} of ${results.length} fixtures could not be evaluated`,
    );
  }
  const failed = results.filter(
    (result) => result.status === 'evaluated' && !result.verified,
  );
  if (failed.length > 0) {
    reportReasons.push(
      `${failed.length} of ${results.length} fixtures did not meet expectations`,
    );
  }

  return {
    status: unverified.length > 0 ? 'unverified_missing_audio' : 'evaluated',
    verified:
      unverified.length === 0 &&
      failed.length === 0 &&
      results.length === params.fixtures.length,
    fixtures: results,
    reasons: reportReasons,
  };
}

export const MULTI_ACT_AUDIO_MANIFEST_FORMAT = 'dokkit.multi-act-audio.v1';

export type MultiActAudioManifest = {
  format: typeof MULTI_ACT_AUDIO_MANIFEST_FORMAT;
  fixtures: MultiActAudioFixture[];
};

/**
 * Validate a JSON manifest without throwing. Valid fixtures are returned;
 * every rejected field is reported so a partial manifest cannot look complete.
 */
export function parseMultiActAudioManifest(value: unknown): {
  fixtures: MultiActAudioFixture[];
  errors: string[];
} {
  const errors: string[] = [];
  const fixtures: MultiActAudioFixture[] = [];

  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return { fixtures, errors: ['manifest: expected an object'] };
  }

  const record = value as Record<string, unknown>;
  if (record.format !== MULTI_ACT_AUDIO_MANIFEST_FORMAT) {
    errors.push(`manifest.format: expected ${MULTI_ACT_AUDIO_MANIFEST_FORMAT}`);
  }

  if (!Array.isArray(record.fixtures)) {
    errors.push('manifest.fixtures: expected an array');
    return { fixtures, errors };
  }

  record.fixtures.forEach((item, index) => {
    const path = `fixtures[${index}]`;
    if (item == null || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    const entry = item as Record<string, unknown>;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const audioPath = typeof entry.audioPath === 'string' ? entry.audioPath.trim() : '';
    if (!id) errors.push(`${path}.id: expected a non-empty string`);
    if (!audioPath) errors.push(`${path}.audioPath: expected a non-empty string`);

    const expectedRaw = entry.expected;
    if (expectedRaw == null || typeof expectedRaw !== 'object' || Array.isArray(expectedRaw)) {
      errors.push(`${path}.expected: expected an object`);
      return;
    }
    const expected = expectedRaw as Record<string, unknown>;
    const minActs = expected.minActs;
    if (typeof minActs !== 'number' || !Number.isInteger(minActs) || minActs < 0) {
      errors.push(`${path}.expected.minActs: expected a non-negative integer`);
      return;
    }

    let maxActs: number | undefined;
    if (expected.maxActs != null) {
      if (
        typeof expected.maxActs !== 'number' ||
        !Number.isInteger(expected.maxActs) ||
        expected.maxActs < minActs
      ) {
        errors.push(`${path}.expected.maxActs: expected an integer >= minActs`);
        return;
      }
      maxActs = expected.maxActs;
    }

    let actionVerbs: string[] | undefined;
    if (expected.actionVerbs != null) {
      if (
        !Array.isArray(expected.actionVerbs) ||
        expected.actionVerbs.some((verb) => typeof verb !== 'string' || !verb.trim())
      ) {
        errors.push(`${path}.expected.actionVerbs: expected non-empty strings`);
        return;
      }
      actionVerbs = expected.actionVerbs.map((verb) => verb.trim());
    }

    if (expected.mustNotCreate != null && typeof expected.mustNotCreate !== 'boolean') {
      errors.push(`${path}.expected.mustNotCreate: expected a boolean`);
      return;
    }

    if (errors.some((error) => error.startsWith(path))) return;

    fixtures.push({
      id,
      audioPath,
      language: typeof entry.language === 'string' ? entry.language : null,
      todayIso: typeof entry.todayIso === 'string' ? entry.todayIso : undefined,
      expected: {
        minActs,
        ...(maxActs != null ? { maxActs } : {}),
        ...(actionVerbs ? { actionVerbs } : {}),
        ...(expected.mustNotCreate != null
          ? { mustNotCreate: expected.mustNotCreate as boolean }
          : {}),
      },
    });
  });

  return { fixtures, errors };
}
