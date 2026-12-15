import { describe, expect, it, vi } from 'vitest';
import { prefetchNavRoutes } from '../prefetchRoutes';

const items = [
  { key: 'today', path: '/' },
  { key: 'jobs', path: '/jobs', pro: true },
  { key: 'meetings', path: '/meetings', pro: true },
  { key: 'travel', path: '/travel', pro: true },
];

describe('prefetchNavRoutes', () => {
  it('prefetches the other routes for a pro account', () => {
    const prefetch = vi.fn();
    prefetchNavRoutes({ prefetch }, items, 'today', true);

    expect(prefetch.mock.calls.map(([href]) => href)).toEqual(['/jobs', '/meetings', '/travel']);
  });

  it('skips the active route and locked pro routes', () => {
    const prefetch = vi.fn();
    prefetchNavRoutes({ prefetch }, items, 'jobs', false);

    expect(prefetch.mock.calls.map(([href]) => href)).toEqual(['/']);
  });
});
