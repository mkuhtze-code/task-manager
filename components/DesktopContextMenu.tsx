'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useMotionDismiss } from '@/lib/ui/motion';

export type DesktopContextMenuItem = {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  testId?: string;
};

/**
 * Desktop right-click menu. It is portalled to <body> so it is never clipped
 * by a pane or the sidebar, and closes on Escape, outside press, scroll or
 * resize.
 */
export default function DesktopContextMenu({
  x,
  y,
  label,
  items,
  onClose,
}: {
  x: number;
  y: number;
  label: string;
  items: DesktopContextMenuItem[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const { closing, close } = useMotionDismiss(onClose, 150);

  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    first?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const buttons = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []
      );
      if (!buttons.length) return;
      event.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'ArrowDown'
        ? (current + 1) % buttons.length
        : (current - 1 + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    const dismiss = () => close();
    const onScroll = (event: Event) => {
      // Scrolling inside a tall menu must not dismiss it.
      if (menuRef.current?.contains(event.target as Node)) return;
      close();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [close]);

  if (typeof document === 'undefined') return null;
  const width = 220;
  const maxHeight = typeof window === 'undefined' ? 420 : Math.min(420, window.innerHeight * 0.8);
  const height = Math.min(items.length * 46 + 16, maxHeight);
  const left = typeof window === 'undefined' ? x : Math.max(8, Math.min(x, window.innerWidth - width - 8));
  const top = typeof window === 'undefined' ? y : Math.max(8, Math.min(y, window.innerHeight - height - 8));

  return createPortal(
    <div
      ref={menuRef}
      className={`desk-context-menu motion-origin ${closing ? 'motion-origin-out' : 'motion-origin-in'}`}
      role="menu"
      aria-label={label}
      data-testid="desktop-context-menu"
      style={{
        left,
        top,
        transformOrigin: `${Math.max(0, Math.min(width, x - left))}px ${Math.max(0, Math.min(height, y - top))}px`,
        ['--motion-origin-x' as string]: `${Math.max(0, Math.min(width, x - left))}px`,
        ['--motion-origin-y' as string]: `${Math.max(0, Math.min(height, y - top))}px`,
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={`desk-context-menu__item${item.danger ? ' is-danger' : ''}${item.separatorBefore ? ' has-separator' : ''}`}
          data-testid={item.testId}
          disabled={item.disabled}
          onClick={() => {
            item.onSelect();
            close();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body
  );
}
