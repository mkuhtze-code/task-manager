'use client';

import { useEffect, useState } from 'react';

import { useDialogA11y } from '@/hooks/useDialogA11y';
import { HoldToConfirm } from '@/lib/ui/motion';

export type ConfirmRequest = {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type PendingConfirm = ConfirmRequest & {
  resolve: (confirmed: boolean) => void;
};

let listener: ((request: PendingConfirm) => void) | null = null;

/**
 * Ask for confirmation with the app's own dialog. Destructive actions use the
 * same danger treatment and hold-to-confirm control as other danger sheets.
 */
export function requestConfirm(options: ConfirmRequest): Promise<boolean> {
  if (typeof window === 'undefined' || !listener) return Promise.resolve(false);
  return new Promise((resolve) => {
    listener?.({ ...options, resolve });
  });
}

export function AppConfirmHost() {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const dialogRef = useDialogA11y<HTMLElement>(() => respond(false));

  useEffect(() => {
    const onRequest = (request: PendingConfirm) => {
      setPending((current) => {
        if (current) current.resolve(false);
        return request;
      });
    };
    listener = onRequest;
    return () => {
      if (listener === onRequest) listener = null;
    };
  }, []);

  function respond(confirmed: boolean) {
    setPending((current) => {
      current?.resolve(confirmed);
      return null;
    });
  }

  if (!pending) return null;

  const danger = pending.danger !== false;
  const title = pending.title ?? (danger ? 'Confirm change' : 'Confirm');
  const confirmLabel = pending.confirmLabel ?? 'Confirm';
  const cancelLabel = pending.cancelLabel ?? 'Cancel';

  return (
    <div
      className="sheet-backdrop confirm-sheet-backdrop"
      onClick={() => respond(false)}
      role="presentation"
    >
      <section
        ref={dialogRef}
        className="sheet-panel confirm-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-sheet-title"
        aria-describedby="confirm-sheet-message"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="confirm-sheet-title" className="confirm-sheet__title">{title}</h2>
        <p id="confirm-sheet-message" className="confirm-sheet__message">{pending.message}</p>
        <div className="confirm-sheet__actions">
          <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={() => respond(false)}>
            {cancelLabel}
          </button>
          {danger ? (
            <HoldToConfirm
              className="btn btn-danger confirm-sheet__confirm"
              hint="Hold"
              onClickFallback={() => respond(true)}
              onConfirm={() => respond(true)}
            >
              {confirmLabel}
            </HoldToConfirm>
          ) : (
            <button type="button" className="btn btn-steel confirm-sheet__confirm" onClick={() => respond(true)}>
              {confirmLabel}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
