import { describe, expect, it } from 'vitest';
import { findTripMention, normalizeTripName, resolveTripPlace } from '../matchTrip';

const TRIPS = [
  { id: 'trip-fiji', name: 'Fiji', start_date: '2026-12-19', end_date: '2026-12-26' },
  { id: 'trip-ny', name: 'New York, 2026!', start_date: '2027-01-10', end_date: '2027-01-15' },
];

describe('trip name matching', () => {
  it('ignores case, punctuation, leading "the" and a "trip" suffix', () => {
    expect(normalizeTripName('The Fiji Trip!')).toEqual(['fiji']);
    expect(normalizeTripName('New York, 2026!')).toEqual(['new', 'york', '2026']);
  });

  it('links "the fiji trip" to the existing Fiji trip', () => {
    expect(findTripMention('Check in to hotel at 2pm tomorrow for the fiji trip', TRIPS)?.id).toBe('trip-fiji');
    expect(findTripMention('FIJI', TRIPS)?.id).toBe('trip-fiji');
    expect(findTripMention('Dinner in new york 2026 trip', TRIPS)?.id).toBe('trip-ny');
  });

  it('returns null when no trip is named', () => {
    expect(findTripMention('Check in to hotel tomorrow', TRIPS)).toBeNull();
    expect(findTripMention('', TRIPS)).toBeNull();
  });
});

describe('trip place resolution', () => {
  it('prefers the matching trip day base location, then a stay, then the trip name', () => {
    expect(resolveTripPlace({
      tripName: 'Fiji',
      preferredDate: '2026-12-20',
      tripDays: [
        { date: '2026-12-19', base_location_text: 'Nadi' },
        { date: '2026-12-20', base_location_text: 'Denarau' },
      ],
    })).toBe('Denarau');
    expect(resolveTripPlace({
      tripName: 'Fiji',
      accommodations: [{ location_text: 'Sofitel Fiji', check_in_date: '2026-12-19' }],
    })).toBe('Sofitel Fiji');
    expect(resolveTripPlace({ tripName: 'Fiji' })).toBe('Fiji');
  });
});
