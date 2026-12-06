import { describe, expect, it } from 'vitest';
import {
  canTransitionTravelBooking,
  resolveTravelEvidenceStatus,
  validateTravelBookingTransition,
} from '../travelBookingLifecycle';

describe('Travel booking lifecycle', () => {
  it('allows normal hold, confirmation, change and completion paths', () => {
    expect(canTransitionTravelBooking('unconfirmed', 'held')).toBe(true);
    expect(canTransitionTravelBooking('held', 'confirmed')).toBe(true);
    expect(canTransitionTravelBooking('confirmed', 'changed')).toBe(true);
    expect(canTransitionTravelBooking('changed', 'confirmed')).toBe(true);
    expect(canTransitionTravelBooking('confirmed', 'completed')).toBe(true);
  });

  it('does not reopen cancelled or completed records', () => {
    expect(validateTravelBookingTransition('cancelled', 'confirmed').ok).toBe(false);
    expect(validateTravelBookingTransition('completed', 'changed').ok).toBe(false);
  });

  it('does not equate user-entered confirmation with provider verification', () => {
    expect(resolveTravelEvidenceStatus({ hasAttachment: false, requested: 'provider_verified' })).toBe('unverified');
    expect(resolveTravelEvidenceStatus({ hasAttachment: true, requested: 'documented' })).toBe('documented');
    expect(resolveTravelEvidenceStatus({ hasAttachment: false, requested: 'documented' })).toBe('unverified');
  });
});
