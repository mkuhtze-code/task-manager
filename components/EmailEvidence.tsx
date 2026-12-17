'use client';

import type { Task } from '@/lib/taskTypes';

function formatReceived(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/**
 * Read-only source email shown in a task's Info section. The editable task
 * notes stay separate; this evidence keeps the full readable thread reachable.
 */
export function TaskEmailEvidence({ task }: { task: Task }) {
  const summary = task.source_email_summary?.trim() || '';
  const body = task.source_email_body?.trim() || '';
  const hasEmail = !!(task.source_email_subject || task.source_email_from || summary || body);
  if (!hasEmail) return null;

  return (
    <div className="task-email-evidence" aria-label="Source email">
      <div className="task-email-evidence__head">
        <span className="task-email-evidence__kicker">SOURCE EMAIL</span>
        <strong>{task.source_email_subject || 'Email'}</strong>
        <small>
          {task.source_email_from || 'Unknown sender'}
          {task.source_email_received_at ? ' · ' + formatReceived(task.source_email_received_at) : ''}
        </small>
      </div>
      {summary ? <p className="task-email-evidence__summary">{summary}</p> : null}
      {body ? (
        <details className="task-email-evidence__full">
          <summary>Show full email</summary>
          <pre>{body}</pre>
        </details>
      ) : null}
    </div>
  );
}
