'use client';

import type { MouseEvent } from 'react';
import type { CommitmentAction } from '@/lib/meetings/commitmentDetail';

export default function CommitmentActionButton({
  action,
  variant = 'quiet',
  className = '',
  disabled = false,
  busyLabel,
  onAction,
}: {
  action: CommitmentAction;
  variant?: 'primary' | 'quiet' | 'danger';
  className?: string;
  disabled?: boolean;
  busyLabel?: string;
  onAction: (action: CommitmentAction) => void;
}) {
  const classes = ['commitment-btn', `commitment-btn--${variant}`, className].filter(Boolean).join(' ');
  const label = disabled && busyLabel ? busyLabel : action.label;

  if (action.kind === 'link') {
    const external = action.href.startsWith('http');
    return (
      <a
        className={classes}
        href={action.href}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {label}
      </a>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      disabled={disabled}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        if (!disabled) onAction(action);
      }}
    >
      {label}
    </button>
  );
}
