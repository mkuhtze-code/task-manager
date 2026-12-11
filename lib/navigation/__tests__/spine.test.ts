import { describe, expect, it } from 'vitest';
import { NAVIGATION_SPINE, lensForPath, spineIndexForPath } from '../spine';

describe('navigation spine', () => {
  it('keeps the four lenses in product order', () => {
    expect(NAVIGATION_SPINE.map((item) => [item.key, item.path, item.pro])).toEqual([
      ['today', '/', false],
      ['jobs', '/jobs', true],
      ['meetings', '/meetings', true],
      ['travel', '/travel', true],
    ]);
  });

  it.each([
    ['/', 'today'],
    ['/jobs', 'jobs'],
    ['/jobs/a1000000-0000-4000-8000-000000000003', 'jobs'],
    ['/meetings', 'meetings'],
    ['/meetings/m-1', 'meetings'],
    ['/travel', 'travel'],
    ['/travel/t-1', 'travel'],
    // Calendar is a lens on Today, not a fifth destination.
    ['/calendar', 'today'],
    ['/jobs-archive', null],
    ['/incoming', null],
    ['/account', null],
    [null, null],
  ])('maps %s to %s', (path, expected) => {
    expect(lensForPath(path)).toBe(expected);
  });

  it('returns the swipe index or -1 outside the spine', () => {
    expect(spineIndexForPath('/')).toBe(0);
    expect(spineIndexForPath('/calendar')).toBe(0);
    expect(spineIndexForPath('/travel/t-1')).toBe(3);
    expect(spineIndexForPath('/incoming')).toBe(-1);
    expect(spineIndexForPath(null)).toBe(-1);
  });
});
