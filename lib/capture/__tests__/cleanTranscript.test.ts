import { describe, expect, it } from 'vitest';
import { applyCaptureSpeechCorrections, cleanCaptureTranscript, learnCaptureSpeechCorrection } from '../cleanTranscript';

describe('cleanCaptureTranscript', () => {
  it('removes hesitation fillers without damaging action order or connectors', () => {
    expect(cleanCaptureTranscript('Um call Ben before lunch and then uh email Sarah after the site visit'))
      .toBe('call Ben before lunch and then email Sarah after the site visit.');
  });

  it('preserves list and sentence breaks while removing marked you-know filler', () => {
    expect(cleanCaptureTranscript('Pick up timber, you know, then drop it at Hobson Street; call Ben'))
      .toBe('Pick up timber, then drop it at Hobson Street; call Ben.');
  });

  it('prefers an explicit spoken temporal correction', () => {
    expect(cleanCaptureTranscript('Call the supplier tomorrow… actually, Friday'))
      .toBe('Call the supplier Friday.');
  });

  it('biases a high-similarity unique lexicon match and leaves ambiguous matches alone', () => {
    expect(cleanCaptureTranscript('Meet at Hobsen Street', ['Hobson Street']))
      .toBe('Meet at Hobson Street.');
    expect(cleanCaptureTranscript('Meet at Hobsen', ['Hobson', 'Hobsen']))
      .toBe('Meet at Hobsen.');
  });

  it('learns a single in-session correction only when the replacement is a workspace lexicon term', () => {
    const correction = learnCaptureSpeechCorrection('Meet Hobsen Street', 'Meet Hobson Street', ['Hobson Street']);
    expect(correction).toEqual({ source: 'hobsen', target: 'Hobson' });
    expect(applyCaptureSpeechCorrections('Meet Hobsen tomorrow.', { hobsen: 'Hobson' }))
      .toBe('Meet Hobson tomorrow.');
    expect(learnCaptureSpeechCorrection('Meet Hobsen Street', 'Meet at Hobson Street', ['Hobson Street']))
      .toBeNull();
  });

  it('does not rewrite ordinary operational wording', () => {
    expect(cleanCaptureTranscript('Then call Ben before the delivery and after that inspect the site'))
      .toBe('Then call Ben before the delivery and after that inspect the site.');
  });
});
