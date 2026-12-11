/**
 * The one navigation spine.
 *
 * Today, Jobs, Meetings and Travel are the four lenses. Every frame control
 * (mobile dock, desktop rail, swipe order) reads this list and `lensForPath`,
 * so a route can never be "Today" in one place and "nothing" in another.
 */

export type SpineLens = 'today' | 'jobs' | 'meetings' | 'travel';

export type SpineItem = {
  key: SpineLens;
  label: string;
  path: string;
  pro: boolean;
};

export const NAVIGATION_SPINE: readonly SpineItem[] = [
  { key: 'today', label: 'Today', path: '/', pro: false },
  { key: 'jobs', label: 'Jobs', path: '/jobs', pro: true },
  { key: 'meetings', label: 'Meetings', path: '/meetings', pro: true },
  { key: 'travel', label: 'Travel', path: '/travel', pro: true },
];

/** The lens a route belongs to, or null for routes outside the spine. */
export function lensForPath(pathname: string | null | undefined): SpineLens | null {
  if (!pathname) return null;
  if (pathname === '/') return 'today';
  // Calendar is a time lens on Today, not a fifth destination. It keeps the
  // Today tab selected so the frame never shows a lens it does not own.
  if (pathname === '/calendar' || pathname.startsWith('/calendar/')) return 'today';
  for (const item of NAVIGATION_SPINE) {
    if (item.key === 'today') continue;
    if (pathname === item.path || pathname.startsWith(`${item.path}/`)) {
      return item.key;
    }
  }
  return null;
}

/** Position in the spine, used by the mobile swipe order. -1 when outside it. */
export function spineIndexForPath(pathname: string | null | undefined): number {
  const lens = lensForPath(pathname);
  if (!lens) return -1;
  return NAVIGATION_SPINE.findIndex((item) => item.key === lens);
}
