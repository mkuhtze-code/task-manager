import { describe, expect, it } from 'vitest';
import { validateTravelDisruptionStatusTransition } from '../travelDisruptionLifecycle';

describe('Travel disruption review lifecycle', () => {
  it('supports open, acknowledged and resolved/dismissed paths', () => {
    expect(validateTravelDisruptionStatusTransition('open','acknowledged').ok).toBe(true);
    expect(validateTravelDisruptionStatusTransition('acknowledged','resolved').ok).toBe(true);
    expect(validateTravelDisruptionStatusTransition('open','dismissed').ok).toBe(true);
  });
  it('keeps resolved and dismissed events terminal', () => {
    expect(validateTravelDisruptionStatusTransition('resolved','open').ok).toBe(false);
    expect(validateTravelDisruptionStatusTransition('dismissed','acknowledged').ok).toBe(false);
  });
});
