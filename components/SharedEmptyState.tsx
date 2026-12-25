import type { ReactNode } from 'react';

/**
 * One empty-state pattern for every surface: a quiet mark, a short title,
 * one plain sentence, and one clear action.
 */
export default function SharedEmptyState({
  title,
  description,
  action,
  filtered = false,
  className = '',
}: {
  title: string;
  description: string;
  action?: ReactNode;
  filtered?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`empty-state empty-state--shared ins-surface-state ${filtered ? 'ins-surface-state--filtered' : 'ins-surface-state--empty'}${className ? ` ${className}` : ''}`}
    >
      <span className="ins-surface-state__mark" aria-hidden="true" />
      <div className="empty-state-title">{title}</div>
      <div className="empty-state-sub">{description}</div>
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}
