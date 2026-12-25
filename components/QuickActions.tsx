'use client';

import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import { useMotionDismiss, useMotionOriginStyle } from '@/lib/ui/motion';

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
  const { closing, close } = useMotionDismiss(onClose);
  const dialogRef = useDialogA11y<HTMLElement>(close);
  const openedAtRef = useRef(Date.now());
  const [originEl, setOriginEl] = useState<HTMLElement | null>(null);
  const originStyle = useMotionOriginStyle(null, originEl);
  const setSectionRef = useCallback(
    (node: HTMLElement | null) => {
      dialogRef(node);
      setOriginEl(node);
    },
    [dialogRef]
  );
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="quick-actions__backdrop"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        // A long hold opens this menu before the finger lifts. Ignore the
        // click that belongs to the opening gesture; a fresh tap closes it.
        if (Date.now() - openedAtRef.current < 450) return;
        close();
      }}
    >
      <section
        ref={setSectionRef}
        className={`quick-actions sheet-panel motion-origin ${closing ? 'motion-origin-out' : 'motion-origin-in'}`}
        style={originStyle}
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
          <SheetDismiss onDismiss={close} label="Close quick actions" autoFocus />
        </header>
        <div className="quick-actions__list">
          {actions.map((action) =>
            action.href ? (
              <Link
                key={action.label}
                href={action.href}
                className={`quick-actions__button${action.primary ? ' is-primary' : ''}`}
                data-testid={action.testId}
                onClick={close}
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
                  close();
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
