import { describe, expect, it } from 'vitest';
import { buildCaptureSpeechCorrectionMap, promoteAcceptedCaptureCorrections } from '../speechDictionary';

describe('durable Capture speech dictionary', () => {
  it('loads a unique accepted mapping and omits conflicting mappings', () => {
    expect(buildCaptureSpeechCorrectionMap([
      { source_token: 'hobsen', target_token: 'Hobson' },
      { source_token: 'mellons', target_token: 'Mellons' },
      { source_token: 'riverside', target_token: 'Riverside' },
      { source_token: 'hobsen', target_token: 'Hobson' },
    ], ['Hobson Street'])).toEqual({ hobsen: 'Hobson' });

    expect(buildCaptureSpeechCorrectionMap([
      { source_token: 'riverside', target_token: 'Riverside Apartments' },
      { source_token: 'riverside', target_token: 'Riverside Renovation' },
    ], ['Riverside Apartments', 'Riverside Renovation'])).toEqual({});
  });

  it('does not apply a durable correction after its workspace term disappears', () => {
    expect(buildCaptureSpeechCorrectionMap(
      [{ source_token: 'hobzun', target_token: 'Hobson' }],
      ['Riverside Apartments'],
    )).toEqual({});
  });

  it('promotes only corrections whose target is in the workspace and in an accepted proposal', () => {
    const corrections = { hobsen: 'Hobson', mellons: 'Mellons', random: 'Unknown' };
    expect(promoteAcceptedCaptureCorrections(
      corrections,
      [{ summary: 'Meet Hobson', sourceText: 'Meet Hobsen Street tomorrow' }],
      ['Hobson Street', 'Mellons Bay'],
    )).toEqual([{ source_token: 'hobsen', target_token: 'Hobson' }]);
  });

  it('does not promote on edit alone, an unaccepted sibling, or an ambiguous target', () => {
    expect(promoteAcceptedCaptureCorrections(
      { hobsen: 'Hobson' }, [], ['Hobson Street'],
    )).toEqual([]);
    expect(promoteAcceptedCaptureCorrections(
      { hobsen: 'Hobson' },
      [{ summary: 'Email Sarah', sourceText: 'Email Sarah Friday' }],
      ['Hobson Street'],
    )).toEqual([]);
  });
});
