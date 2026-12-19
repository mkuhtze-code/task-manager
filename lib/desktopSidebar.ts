/**
 * Desktop sidebar preference.
 *
 * The collapsed rail is presentation only. It is remembered between visits in
 * local storage and never changes routes, data or behaviour.
 */

export const DESKTOP_SIDEBAR_COLLAPSED_KEY = 'dokkit.desktop-sidebar.collapsed.v1';

export function readDesktopSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DESKTOP_SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    // Storage can be blocked; keep the expanded rail.
    return false;
  }
}

export function writeDesktopSidebarCollapsed(collapsed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DESKTOP_SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage can be blocked; the rail still works for this visit.
  }
}

export function formatNavCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return safe > 99 ? '99+' : String(safe);
}
