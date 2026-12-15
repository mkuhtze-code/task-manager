'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * Quiet control: a non-modal popover panel (dropdown style).
 * It is named for assistive technology and returns focus on Escape, but never
 * traps focus because users must be able to move naturally to the surrounding page.
 */
export default function PillReveal(props: {
  label: string;
  count?: number;
  children: ReactNode;
  /** Prefer 'end' when the trigger sits on the right of the bar. */
  align?: 'start' | 'end';
  className?: string;
  /** Extra classes on the overlay panel (e.g. pill-reveal-panel--wide). */
  panelClassName?: string;
  /** Called when the panel closes, before its contents unmount. */
  onClose?: () => void;
  /** Called when the panel opens or closes. */
  onOpenChange?: (open: boolean) => void;
}) {
  const {
    label,
    count,
    children,
    align = 'start',
    className = '',
    panelClassName = '',
    onClose,
    onOpenChange,
  } = props;
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const triggerId = useId();
  const panelId = useId();
  const onCloseRef = useRef(onClose);
  const onOpenChangeRef = useRef(onOpenChange);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  function closePanel() {
    setOpen(false);
    onCloseRef.current?.();
    onOpenChangeRef.current?.(false);
  }

  useEffect(() => {
    if (!open) return;

    const panel = wrapRef.current?.querySelector<HTMLElement>('[role="dialog"]');
    const focusTarget = panel?.querySelector<HTMLElement>(
      'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input:not([type="hidden"]):not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), [contenteditable="true"]:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
    ) ?? panel;

    if (focusTarget) {
      requestAnimationFrame(() => {
        if (panel && document.body.contains(panel)) focusTarget.focus();
      });
    }

    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        closePanel();
      }
    }
    document.addEventListener('mousedown', onDoc);
    return () => {
      document.removeEventListener('mousedown', onDoc);
    };
  }, [open]);

  const panelClasses = [
    'pill-reveal-panel',
    align === 'end' ? 'align-end' : '',
    panelClassName,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={`pill-reveal${open ? ' is-open' : ''} ${className}`.trim()}
      ref={wrapRef}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        // Close the non-modal disclosure before the event reaches an enclosing modal.
        event.preventDefault();
        event.stopPropagation();
        closePanel();
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={open ? 'meeting-pill meeting-pill--primary' : 'meeting-pill'}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={panelId}
        onClick={() => {
          if (open) closePanel();
          else {
            setOpen(true);
            onOpenChangeRef.current?.(true);
          }
        }}
      >
        {label}
        {typeof count === 'number' && count > 0 ? (
          <span className="pill-reveal-count">{count}</span>
        ) : null}
      </button>
      {open && (
        <div
          id={panelId}
          className={panelClasses}
          role="dialog"
          aria-labelledby={triggerId}
          tabIndex={-1}
        >
          {children}
        </div>
      )}
    </div>
  );
}
