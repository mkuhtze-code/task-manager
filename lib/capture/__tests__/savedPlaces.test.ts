import { describe, expect, it } from 'vitest';
import { findSavedPlaceMatch, validateSavedPlaceDraft, type SavedPlace } from '../savedPlaces';

const place = (id: string, name: string, keywords: string[] = []): SavedPlace => ({
  id, user_id: 'user-1', name, keywords, note: null,
  created_at: '2026-10-25T00:00:00Z', updated_at: '2026-10-25T00:00:00Z',
});

describe('saved place confirmation contract helpers', () => {
  it('requires a non-empty user-confirmed name and normalizes optional fields', () => {
    expect(() => validateSavedPlaceDraft({ name: '  ', keywords: [], note: null })).toThrow('Enter a name');
    expect(validateSavedPlaceDraft({
      name: '  Sky   City ', keywords: [' hotel ', '', 'hotel'], note: '  entrance  ',
    })).toEqual({ name: 'Sky City', keywords: ['hotel'], note: 'entrance' });
  });

  it('matches an exact saved name or keyword deterministically', () => {
    const sky = place('1', 'Sky City', ['casino']);
    expect(findSavedPlaceMatch('Meet at Sky City tomorrow', [sky])).toEqual(sky);
    expect(findSavedPlaceMatch('Go to the casino', [sky])).toEqual(sky);
    expect(findSavedPlaceMatch('Skyline project meeting', [sky])).toBeNull();
  });

  it('does not choose when multiple saved places match', () => {
    const places = [place('1', 'Office', ['work']), place('2', 'Client office', ['work'])];
    expect(findSavedPlaceMatch('Go to work', places)).toBeNull();
  });

  it('does not create or infer a place as a side effect', () => {
    expect(findSavedPlaceMatch('Visit somewhere new', [])).toBeNull();
  });
});
