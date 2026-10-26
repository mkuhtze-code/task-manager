import './CutLineBadge.css';

type CutLineBadgeProps = {
  className?: string;
};

/**
 * A quiet, colour-led heads-up for tasks that fall beyond Today's fit cut-line.
 * The label is intentionally fixed so the product language stays consistent.
 */
export function CutLineBadge({ className = '' }: CutLineBadgeProps) {
  return (
    <span className={`cut-line-badge ${className}`.trim()}>
      May not fit
    </span>
  );
}
