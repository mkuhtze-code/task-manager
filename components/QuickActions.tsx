'use client';

import { useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

export type QuickAction = {
  label: string;
  onSelect?: () => void;
  href?: string;
  disabled?: boolean;
  primary?: boolean;
  testId?: string;
};

export default function QuickActions({
  title,
  eyebrow = 'QUICK ACTIONS',
  actions,
  onClose,
}: {
  title: string;
  eyebrow?: string;
  actions: QuickAction[];
  onClose: () => void;
}) {
  const dialogRef = useDialogA11y<HTMLElement>(onClose);
  const openedAtRef = useRef(Date.now());
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="quick-actions__backdrop"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        // A long hold opens this menu before the finger lifts. Ignore the
        // click that belongs to the opening gesture; a fresh tap closes it.
        if (Date.now() - openedAtRef.current < 450) return;
        onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="quick-actions sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`Quick actions for ${title}`}
        data-testid="quick-actions-menu"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="quick-actions__header">
          <div>
            <span className="quick-actions__eyebrow">{eyebrow}</span>
            <h2>{title}</h2>
          </div>
          <SheetDismiss onDismiss={onClose} label="Close quick actions" autoFocus />
        </header>
        <div className="quick-actions__list">
          {actions.map((action) =>
            action.href ? (
              <Link
                key={action.label}
                href={action.href}
                className={`quick-actions__button${action.primary ? ' is-primary' : ''}`}
                data-testid={action.testId}
                onClick={onClose}
              >
                {action.label}
              </Link>
            ) : (
              <button
                key={action.label}
                type="button"
                className={`quick-actions__button${action.primary ? ' is-primary' : ''}`}
                data-testid={action.testId}
                disabled={action.disabled}
                onClick={() => {
                  if (action.disabled) return;
                  action.onSelect?.();
                  onClose();
                }}
              >
                {action.label}
              </button>
            )
          )}
        </div>
      </section>
    </div>,
    document.body
  );
}
