'use client';

import { useState } from 'react';
import { MagneticButton, StateSwap } from '@/lib/ui/motion';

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
  const [opening, setOpening] = useState(false);
  return (
    <MagneticButton
      type="button"
      className="surface-capture-fab gooey-add"
      data-testid="surface-capture-primary"
      data-walkthrough="capture"
      data-opening={opening ? 'true' : undefined}
      onClick={() => {
        setOpening(true);
        onOpen();
        window.setTimeout(() => setOpening(false), 380);
      }}
      aria-label={label}
      title={label}
    >
      <span className="surface-capture-fab__icon gooey-plus" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </span>
      <span className="surface-capture-fab__label"><StateSwap swapKey={label}>{label}</StateSwap></span>
    </MagneticButton>
  );
}
