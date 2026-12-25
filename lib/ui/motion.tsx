'use client';

/**
 * Shared interaction primitives: toggle squash and hold to confirm.
 *
 * Toggle squash styles live in `app/motion.css` and apply through the shared
 * control selectors. Hold to confirm is one button wrapper used by every
 * destructive action, with a short click and the keyboard kept as a fallback
 * to the existing confirmation path.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';

/** Hold length shared by every hold-to-confirm control. */
export const HOLD_CONFIRM_MS = 600;

export type HoldToConfirmProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  /** Runs when the press-and-hold completes. */
  onConfirm: () => void;
  /**
   * Runs on a short pointer click or a keyboard activation. Existing
   * confirmation dialogs stay reachable this way, so hold is a shortcut and
   * never the only path. Without it, keyboard activation confirms directly.
   */
  onClickFallback?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  /** Small visible hint, for example "Hold to delete". Hidden from the name. */
  hint?: string;
  /** Hold length in milliseconds. Clamped to 500–700. */
  holdMs?: number;
  children: ReactNode;
};

export function HoldToConfirm({
  onConfirm,
  onClickFallback,
  hint,
  holdMs = HOLD_CONFIRM_MS,
  className = '',
  disabled,
  style,
  children,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  onContextMenu,
  ...rest
}: HoldToConfirmProps) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef(0);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const [holding, setHolding] = useState(false);
  const duration = Math.min(700, Math.max(500, holdMs));

  const stopFrame = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const resetProgress = useCallback(() => {
    btnRef.current?.style.setProperty('--hold-progress', '0');
  }, []);

  const cancelHold = useCallback(() => {
    stopFrame();
    setHolding(false);
    resetProgress();
  }, [resetProgress, stopFrame]);

  useEffect(
    () => () => {
      stopFrame();
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    },
    [stopFrame],
  );

  const begin = (event: ReactPointerEvent<HTMLButtonElement>) => {
    onPointerDown?.(event);
    if (disabled || event.button !== 0) return;
    if (event.pointerType === 'mouse' && event.buttons !== 1) return;
    stopFrame();
    suppressClickRef.current = false;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional.
    }
    startRef.current = performance.now();
    setHolding(true);
    const el = event.currentTarget;
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startRef.current) / duration));
      el.style.setProperty('--hold-progress', progress.toFixed(3));
      if (progress >= 1) {
        rafRef.current = null;
        suppressClickRef.current = true;
        if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = window.setTimeout(() => {
          suppressClickRef.current = false;
          suppressTimerRef.current = null;
        }, 700);
        setHolding(false);
        el.style.setProperty('--hold-progress', '0');
        onConfirm();
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  };

  const end = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!suppressClickRef.current) cancelHold();
  };

  const handleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (suppressClickRef.current) {
      event.preventDefault();
      return;
    }
    // Keyboard and assistive-tech activations report detail 0. They keep the
    // existing confirmation dialog when there is one, or confirm directly.
    const keyboard = event.detail === 0;
    if (onClickFallback) {
      event.preventDefault();
      onClickFallback(event);
      return;
    }
    if (keyboard) onConfirm();
  };

  return (
    <button
      {...rest}
      ref={btnRef}
      type="button"
      disabled={disabled}
      className={`${className} hold-confirm${holding ? ' is-holding' : ''}`.trim()}
      style={{ ...style, ['--hold-progress' as never]: '0' } as CSSProperties}
      onPointerDown={begin}
      onPointerUp={(event) => {
        end(event);
        onPointerUp?.(event);
      }}
      onPointerCancel={(event) => {
        cancelHold();
        onPointerCancel?.(event);
      }}
      onPointerLeave={(event) => {
        // Mouse hold cancels when the pointer leaves. Touch keeps its capture.
        if (holding && event.pointerType === 'mouse') cancelHold();
        onPointerLeave?.(event);
      }}
      onClick={handleClick}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu?.(event);
      }}
      title={rest.title ?? (hint ? `Hold: ${hint.replace(/^hold to /i, '')}` : undefined)}
    >
      <span className="hold-confirm__ring" aria-hidden="true" />
      <span className="hold-confirm__label">{children}</span>
      {hint ? (
        <span className="hold-confirm__hint" aria-hidden="true">
          {hint}
        </span>
      ) : null}
    </button>
  );
}
