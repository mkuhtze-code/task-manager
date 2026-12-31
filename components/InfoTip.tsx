'use client';

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import './InfoTip.css';

type PanelPlacement = {
  left: number;
  top?: number;
  bottom?: number;
  maxWidth: number;
};

/**
 * Small, shared detail control. The trigger is a keyboard-reachable button.
 * The panel is non-modal, closes on Escape or outside tap, and returns focus
 * to the trigger. It never traps Tab.
 */
export default function InfoTip({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<PanelPlacement | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  function close(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;

    function place() {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const maxWidth = Math.min(300, window.innerWidth - 32);
      const left = Math.min(
        Math.max(16, rect.left + rect.width / 2 - maxWidth / 2),
        Math.max(16, window.innerWidth - 16 - maxWidth),
      );
      const below = window.innerHeight - rect.bottom - 16;
      const above = rect.top - 16;
      if (below < 150 && above > below) {
        setPlacement({ left, bottom: window.innerHeight - rect.top + 8, maxWidth });
      } else {
        setPlacement({ left, top: rect.bottom + 8, maxWidth });
      }
    }

    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);

    const panel = wrapRef.current?.querySelector<HTMLElement>('[role="dialog"]');
    if (panel) {
      requestAnimationFrame(() => {
        if (document.body.contains(panel)) panel.focus({ preventScroll: true });
      });
    }

    function onOutside(event: MouseEvent | TouchEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) close(false);
    }
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside, { passive: true });
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [open]);

  return (
    <span
      ref={wrapRef}
      className={`info-tip${open ? ' is-open' : ''} ${className}`.trim()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="info-tip__trigger"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">i</span>
      </button>
      {open ? (
        <span
          id={panelId}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          className="info-tip__panel"
          style={placement ? (placement as CSSProperties) : undefined}
        >
          {children}
        </span>
      ) : null}
    </span>
  );
}
