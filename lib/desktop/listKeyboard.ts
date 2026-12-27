import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

/**
 * Arrow-key navigation inside a desktop register list.
 *
 * Attach to the list container (`nav` or `ul`). Focus must already be inside
 * the list; ArrowUp / ArrowDown move between visible rows, Home / End jump to
 * the first and last row, and Enter / Space keep their native link/button
 * behaviour so opening a row stays one key press.
 */
export function handleRovingListKeys(event: ReactKeyboardEvent<HTMLElement>): void {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const { key } = event;
  if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
  const container = event.currentTarget;
  const active = document.activeElement as HTMLElement | null;
  if (!active || !container.contains(active)) return;
  const items = Array.from(
    container.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
  ).filter((node) => node.getClientRects().length > 0);
  if (!items.length) return;
  const current = items.indexOf(active);
  if (current < 0) return;
  let next = current;
  if (key === 'ArrowDown') next = Math.min(current + 1, items.length - 1);
  else if (key === 'ArrowUp') next = Math.max(current - 1, 0);
  else if (key === 'Home') next = 0;
  else if (key === 'End') next = items.length - 1;
  event.preventDefault();
  items[next]?.focus();
}
