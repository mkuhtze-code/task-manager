'use client';

import { MagneticButton } from '@/lib/ui/motion';

/**
 * The one capture control for mobile surfaces.
 *
 * It sits at the same fixed point above the dock on Today, Jobs, Meetings and
 * Travel. The label comes from the surface's registered primary action so the
 * control still says what it will create.
 */
export default function SurfaceCapture({
  label,
  onOpen,
}: {
  label: string;
  onOpen: () => void;
}) {
  return (
    <MagneticButton
      type="button"
      className="surface-capture-fab"
      data-testid="surface-capture-primary"
      onClick={onOpen}
      aria-label={label}
      title={label}
    >
      <span className="surface-capture-fab__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
      <span className="surface-capture-fab__label">{label}</span>
    </MagneticButton>
  );
}
