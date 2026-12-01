'use client';

type InstrumentLoadingStateProps = {
  label: string;
  variant?: 'list' | 'detail';
  rows?: number;
};

/** Shared production loading owner for peer lists and object details. */
export default function InstrumentLoadingState({
  label,
  variant = 'list',
  rows = 3,
}: InstrumentLoadingStateProps) {
  const count = Math.max(1, Math.min(6, rows));
  return (
    <div
      className={`ins-loading-state ins-loading-state--${variant}`}
      role="status"
      aria-label={label}
      aria-busy="true"
    >
      <span className="sr-only">{label}</span>
      <div className="ins-loading-state__visual" aria-hidden="true">
        {variant === 'list' ? (
          Array.from({ length: count }, (_, index) => (
            <div className="ins-loading-row" key={index}>
              <span className="ins-loading-row__mark" />
              <span className="ins-loading-row__copy">
                <span className="ins-loading-bar ins-loading-bar--title" />
                <span className="ins-loading-bar ins-loading-bar--meta" />
              </span>
              <span className="ins-loading-bar ins-loading-bar--glance" />
            </div>
          ))
        ) : (
          <>
            <div className="ins-loading-detail__identity">
              <span className="ins-loading-bar ins-loading-bar--eyebrow" />
              <span className="ins-loading-bar ins-loading-bar--heading" />
              <span className="ins-loading-bar ins-loading-bar--context" />
            </div>
            <div className="ins-loading-detail__section">
              <span className="ins-loading-bar ins-loading-bar--section-title" />
              {Array.from({ length: 3 }, (_, index) => (
                <span className="ins-loading-bar ins-loading-bar--detail-row" key={index} />
              ))}
            </div>
            <div className="ins-loading-detail__section ins-loading-detail__section--secondary">
              <span className="ins-loading-bar ins-loading-bar--section-title" />
              <span className="ins-loading-bar ins-loading-bar--detail-row" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
