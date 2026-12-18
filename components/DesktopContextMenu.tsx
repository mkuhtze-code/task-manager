'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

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

  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    first?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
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
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    const close = () => onClose();
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [onClose]);

  if (typeof document === 'undefined') return null;
  const width = 220;
  const height = Math.min(items.length * 44 + 20, 420);
  const left = typeof window === 'undefined' ? x : Math.max(8, Math.min(x, window.innerWidth - width - 8));
  const top = typeof window === 'undefined' ? y : Math.max(8, Math.min(y, window.innerHeight - height - 8));

  return createPortal(
    <div
      ref={menuRef}
      className="desk-context-menu"
      role="menu"
      aria-label={label}
      data-testid="desktop-context-menu"
      style={{ left, top }}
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
            onClose();
            item.onSelect();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body
  );
}
