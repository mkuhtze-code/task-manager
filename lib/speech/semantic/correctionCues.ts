/**
 * Shared spoken-correction cues.
 *
 * The clause splitter and the pre-normalisation merge must agree on what
 * starts a correction. Keeping one list stops the two paths from drifting.
 */
export const CORRECTION_CUE_SOURCE =
  'sorry|actually|no,?\\s+wait|i\\s+mean(?:t)?|rather|scratch\\s+that|correction';

export const CORRECTION_CUE_START_RE = new RegExp(
  `^\\s*(?:${CORRECTION_CUE_SOURCE})\\b[,.\\s]*`,
  'i'
);
