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
  type InputHTMLAttributes,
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


/**
 * Cross-fades a shared skeleton into real content once, on the first load.
 * Cached or already-ready content never sees a skeleton. The wrapper stacks
 * both layers in one grid cell so the swap does not move the page.
 */
export function SkeletonSwap({
  loading,
  label,
  skeleton,
  children,
  className = '',
}: {
  loading: boolean;
  label: string;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [ready, setReady] = useState(!loading);
  const [settled, setSettled] = useState(!loading);
  const [fading, setFading] = useState(false);
  const readyRef = useRef(!loading);

  useEffect(() => {
    if (loading || readyRef.current) return;
    readyRef.current = true;
    setReady(true);
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setSettled(true);
      return;
    }
    setFading(true);
    const timer = window.setTimeout(() => {
      setFading(false);
      setSettled(true);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [loading]);

  // Once the handoff settles, drop the wrapper so the real content sits in
  // the exact layout slot it had before loading started.
  if (settled) return <>{children}</>;

  const showContent = ready || !loading;
  const showSkeleton = !ready || fading;
  return (
    <div
      className={`skeleton-swap${showContent ? ' is-ready' : ' is-loading'}${fading ? ' is-fading' : ''}${className ? ' ' + className : ''}`.trim()}
      aria-busy={loading && !ready}
    >
      {showContent ? (
        <div className="skeleton-swap__content" aria-hidden={loading && !ready ? true : undefined}>
          {children}
        </div>
      ) : null}
      {showSkeleton ? (
        <div className="skeleton-swap__skeleton" aria-hidden="true">
          {skeleton}
        </div>
      ) : null}
      {loading && !ready ? (
        <span className="sr-only" role="status">
          {label}
        </span>
      ) : null}
    </div>
  );
}

export type SearchExpandProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  clearLabel?: string;
  collapseLabel?: string;
  /** Trigger mode shows a compact icon button that opens the input. */
  triggerLabel?: string;
  closeLabel?: string;
  initialOpen?: boolean;
  inputClassName?: string;
};

/** Shared expanding search field used everywhere a search input exists. */
export function SearchExpand({
  value,
  onChange,
  ariaLabel,
  clearLabel = 'Clear search',
  collapseLabel = 'Close search',
  triggerLabel,
  closeLabel,
  initialOpen,
  inputClassName,
  className = '',
  placeholder,
  autoFocus,
  onFocus,
  onBlur,
  onKeyDown,
  ...inputProps
}: SearchExpandProps) {
  const triggerMode = Boolean(triggerLabel && closeLabel);
  const [open, setOpen] = useState(triggerMode ? initialOpen ?? value.length > 0 : false);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!triggerMode || !open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open, triggerMode]);

  const clearAndCollapse = () => {
    onChange('');
    if (triggerMode) {
      setOpen(false);
    } else {
      setFocused(false);
      inputRef.current?.blur();
    }
  };

  if (triggerMode) {
    return (
      <div
        className={`surface-search search-expand search-expand--trigger${open ? ' is-open' : ''}${className ? ' ' + className : ''}`.trim()}
        data-expanded={open}
        role="search"
      >
        {open ? (
          <input
            {...inputProps}
            ref={inputRef}
            type="search"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              onKeyDown?.(event);
              if (event.defaultPrevented) return;
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                clearAndCollapse();
              }
            }}
            className={`search-expand__input${inputClassName ? ' ' + inputClassName : ''}`}
            placeholder={placeholder}
            aria-label={ariaLabel}
            autoFocus={autoFocus}
          />
        ) : null}
        <button
          type="button"
          className="surface-search-button search-expand__trigger"
          aria-label={open ? closeLabel : triggerLabel}
          aria-expanded={open}
          onClick={() => {
            if (open) {
              clearAndCollapse();
            } else {
              setOpen(true);
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10.5 10.5L13.5 13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    );
  }

  const expanded = focused || value.length > 0;
  return (
    <span
      className={`search-expand search-expand--inline${expanded ? ' is-open' : ''}${className ? ' ' + className : ''}`.trim()}
      data-expanded={expanded}
      role="search"
    >
      <input
        {...inputProps}
        ref={inputRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          if (!value) setFocused(false);
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            clearAndCollapse();
          }
        }}
        className={`search-expand__input${inputClassName ? ' ' + inputClassName : ''}`}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
      />
      {expanded ? (
        <button
          type="button"
          className="search-expand__clear"
          tabIndex={value ? undefined : -1}
          aria-label={value ? clearLabel : collapseLabel}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (value) {
              onChange('');
              inputRef.current?.focus();
            } else {
              clearAndCollapse();
            }
          }}
        >
          ×
        </button>
      ) : null}
    </span>
  );
}
