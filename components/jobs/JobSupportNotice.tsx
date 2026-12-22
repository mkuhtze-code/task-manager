'use client';

/**
 * Quiet, non-blocking notice for Job supporting data that did not load.
 * One small line with a retry, never a blocking card.
 */
export default function JobSupportNotice({
  warnings,
  onRetry,
}: {
  warnings: string[];
  onRetry: () => void;
}) {
  if (!warnings.length) return null;
  return (
    <p className="job-support-line" role="status" aria-live="polite">
      <span>{warnings.join(' · ')}</span>
      <button type="button" className="job-support-line__retry btn-text" onClick={() => onRetry()}>
        Retry
      </button>
    </p>
  );
}
