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
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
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



/** ── Part three: origin motion, magnetic press and velocity tilt ───── */

type MotionOriginPoint = { x: number; y: number };
export type MotionOriginAnchor = HTMLElement | null | (() => HTMLElement | null);
/** Computes the origin style for a mounted element from its trigger. */
export function useMotionOriginStyle(
  trigger: MotionOriginAnchor,
  element: HTMLElement | null,
  active = true
): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!active || !element) return;
    const point = resolveMotionOrigin(trigger);
    if (!point) return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return;
    const x = Math.round((point.x - rect.left) * 10) / 10;
    const y = Math.round((point.y - rect.top) * 10) / 10;
    setStyle({
      transformOrigin: `${x}px ${y}px`,
      ['--motion-origin-x' as string]: `${x}px`,
      ['--motion-origin-y' as string]: `${y}px`,
    } as CSSProperties);
    // Measure on open; menus keep their own placement after this point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, element]);
  return style;
}


let lastPointerOrigin: { x: number; y: number; t: number } | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (event) => {
      lastPointerOrigin = { x: event.clientX, y: event.clientY, t: performance.now() };
    },
    { capture: true, passive: true }
  );
}

export function resolveMotionOrigin(trigger?: MotionOriginAnchor): MotionOriginPoint | null {
  if (typeof document === 'undefined') return null;
  const target = typeof trigger === 'function' ? trigger() : trigger;
  const el = target ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  if (el && el !== document.body && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
  }
  if (lastPointerOrigin && performance.now() - lastPointerOrigin.t < 4000) {
    return { x: lastPointerOrigin.x, y: lastPointerOrigin.y };
  }
  return null;
}

/** Sets the transform origin of a surface from the trigger that opened it. */
export function useMotionOrigin<T extends HTMLElement>(
  trigger?: MotionOriginAnchor,
  active = true
) {
  const ref = useRef<T>(null);
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const point = resolveMotionOrigin(trigger);
    if (!point) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return;
    const x = point.x - rect.left;
    const y = point.y - rect.top;
    setStyle({
      transformOrigin: `${Math.round(x * 10) / 10}px ${Math.round(y * 10) / 10}px`,
      ['--motion-origin-x' as string]: `${Math.round(x * 10) / 10}px`,
      ['--motion-origin-y' as string]: `${Math.round(y * 10) / 10}px`,
    } as CSSProperties);
    // Measure once on mount; the surface owns its own placement from here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  return { ref, style };
}

/** Delays unmounting long enough to play the origin close animation. */
export function useMotionDismiss(onClose: () => void, duration = 160) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );
  const close = useCallback(() => {
    if (closingRef.current) return;
    const reduced =
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || duration <= 0) {
      onClose();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    timerRef.current = window.setTimeout(() => {
      closingRef.current = false;
      setClosing(false);
      timerRef.current = null;
      onClose();
    }, duration);
  }, [duration, onClose]);
  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    closingRef.current = false;
    setClosing(false);
  }, []);
  return { closing, close, cancel };
}

const MAGNET_LIMIT = 3.6;

/**
 * Magnetic primary button: fine-pointer presses pull it a few pixels toward
 * the pointer and release springs it back. Keyboard and touch are untouched.
 */
export type MagneticButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function MagneticButton({
  className = '',
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  onBlur,
  disabled,
  style,
  children,
  ...rest
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const activeRef = useRef(false);

  const enabled = () => {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia !== 'function') return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    return window.matchMedia('(pointer: fine)').matches;
  };

  const setPull = (x: number, y: number) => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--magnetic-x', `${x.toFixed(2)}px`);
    el.style.setProperty('--magnetic-y', `${y.toFixed(2)}px`);
  };

  const pullFrom = (clientX: number, clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(dx, dy);
    const factor = length > 0 ? (MAGNET_LIMIT / Math.max(length, MAGNET_LIMIT)) : 0;
    setPull(dx * factor, dy * factor);
  };

  const reset = () => {
    activeRef.current = false;
    ref.current?.classList.remove('is-magnetic');
    setPull(0, 0);
  };

  return (
    <button
      {...rest}
      ref={ref}
      disabled={disabled}
      className={`motion-magnetic${className ? ' ' + className : ''}`}
      style={{ ...style, ['--magnetic-x' as string]: '0px', ['--magnetic-y' as string]: '0px' } as CSSProperties}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (disabled || event.button !== 0 || event.pointerType !== 'mouse' || !enabled()) return;
        activeRef.current = true;
        ref.current?.classList.add('is-magnetic');
        pullFrom(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        if (!activeRef.current || event.pointerType !== 'mouse') return;
        pullFrom(event.clientX, event.clientY);
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event);
        reset();
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        reset();
      }}
      onPointerLeave={(event) => {
        onPointerLeave?.(event);
        if (event.pointerType === 'mouse') reset();
      }}
      onBlur={(event) => {
        onBlur?.(event);
        reset();
      }}
    >
      {children}
    </button>
  );
}

/**
 * Velocity tilt: tilts list cards a little with the direction and speed of
 * scroll or a touch swipe, then eases back flat when movement stops.
 * Off under reduced motion and landscape two-pane layouts.
 */

export function VelocityTilt({
  className = '',
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  const ref = useVelocityTilt<HTMLDivElement>();
  return (
    <div {...rest} ref={ref} className={`${className ? className + ' ' : ''}velocity-tilt`}>
      {children}
    </div>
  );
}

export function useVelocityTilt<T extends HTMLElement>(enabled = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || typeof window === 'undefined') return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const landscapePane =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(orientation: landscape) and (max-height: 560px)').matches;
    if (reduced || landscapePane) return;

    let resetTimer: number | null = null;
    let lastTarget: EventTarget | null = null;
    let lastTop = 0;
    let lastLeft = 0;
    let lastTime = 0;
    let touch: { id: number; x: number; y: number; t: number } | null = null;

    const clamp = (value: number) => Math.max(-1.5, Math.min(1.5, value));
    const setTilt = (x: number, y: number) => {
      el.style.setProperty('--tilt-x', `${clamp(x).toFixed(2)}deg`);
      el.style.setProperty('--tilt-y', `${clamp(y).toFixed(2)}deg`);
    };
    const scheduleReset = () => {
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        setTilt(0, 0);
        resetTimer = null;
      }, 50);
    };

    const onScroll = (event: Event) => {
      const target = event.target;
      let top = 0;
      let left = 0;
      if (target === document || target === document.documentElement) {
        top = window.scrollY;
        left = window.scrollX;
      } else if (target instanceof HTMLElement) {
        top = target.scrollTop;
        left = target.scrollLeft;
      }
      const now = performance.now();
      if (target !== lastTarget || lastTime === 0) {
        lastTarget = target;
        lastTop = top;
        lastLeft = left;
        lastTime = now;
        return;
      }
      const dt = Math.max(8, now - lastTime);
      const dy = top - lastTop;
      const dx = left - lastLeft;
      lastTarget = target;
      lastTop = top;
      lastLeft = left;
      lastTime = now;
      if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
      const speedX = (dx / dt) * 16;
      const speedY = (dy / dt) * 16;
      const strength = Math.min(1, Math.hypot(speedX, speedY) / 24);
      setTilt(-speedY * 0.09 * strength, speedX * 0.09 * strength);
      scheduleReset();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      touch = { id: event.pointerId, x: event.clientX, y: event.clientY, t: performance.now() };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!touch || event.pointerId !== touch.id) return;
      const now = performance.now();
      const dt = Math.max(8, now - touch.t);
      const dx = event.clientX - touch.x;
      const dy = event.clientY - touch.y;
      touch = { id: event.pointerId, x: event.clientX, y: event.clientY, t: now };
      if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
      const speedX = (dx / dt) * 16;
      const speedY = (dy / dt) * 16;
      const strength = Math.min(1, Math.hypot(speedX, speedY) / 26);
      setTilt(-speedY * 0.085 * strength, speedX * 0.085 * strength);
      scheduleReset();
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (touch && event.pointerId === touch.id) touch = null;
      scheduleReset();
    };

    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    el.addEventListener('pointerdown', onPointerDown, { passive: true });
    el.addEventListener('pointermove', onPointerMove, { passive: true });
    el.addEventListener('pointerup', onPointerEnd, { passive: true });
    el.addEventListener('pointercancel', onPointerEnd, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerEnd);
      el.removeEventListener('pointercancel', onPointerEnd);
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      setTilt(0, 0);
    };
  }, [enabled]);
  return ref;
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
  const dissolveGhost = useDissolveGhost(value);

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
      {dissolveGhost ? (
        <span key={dissolveGhost.id} className="motion-dissolve-ghost search-expand__ghost" aria-hidden="true">
          {dissolveGhost.text}
        </span>
      ) : null}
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

type PopNumberProps = {
  value: string | number;
  className?: string;
  as?: 'span' | 'strong';
};

/** Count value that pops with a small scale and settle only after the first paint. */
export function PopNumber({ value, className = '', as: Tag = 'span' }: PopNumberProps) {
  const [pulses, setPulses] = useState(0);
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    setPulses((count) => count + 1);
  }, [value]);
  return (
    <Tag
      key={pulses}
      className={`motion-pop${pulses > 0 ? ' is-popping' : ''}${className ? ` ${className}` : ''}`}
    >
      {value}
    </Tag>
  );
}

type StateSwapProps = {
  swapKey: string | number | boolean | null | undefined;
  children: ReactNode;
  className?: string;
};

/** In-place text that slides and fades on change, without animating first paint. */
export function StateSwap({ swapKey, children, className = '' }: StateSwapProps) {
  const [swaps, setSwaps] = useState(0);
  const previous = useRef(swapKey);
  useEffect(() => {
    if (previous.current === swapKey) return;
    previous.current = swapKey;
    setSwaps((count) => count + 1);
  }, [swapKey]);
  return (
    <span
      key={swaps}
      className={`motion-swap${swaps > 0 ? ' is-swapping' : ''}${className ? ` ${className}` : ''}`}
    >
      {children}
    </span>
  );
}

/** Pointer-driven 3D tilt. Desktop fine pointers only; no effect for touch or reduced motion. */
export function use3DTilt() {
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetElement = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    element.style.setProperty('--tilt3d-x', '0deg');
    element.style.setProperty('--tilt3d-y', '0deg');
    element.style.setProperty('--tilt3d-lift', '0px');
    element.classList.remove('is-tilting');
  }, []);
  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);
  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 960px)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    element.style.setProperty('--tilt3d-x', `${(-y * 0.8).toFixed(2)}deg`);
    element.style.setProperty('--tilt3d-y', `${(x * 0.8).toFixed(2)}deg`);
    element.style.setProperty('--tilt3d-lift', '-2px');
    element.classList.add('is-tilting');
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => resetElement(element), 160);
  }, [resetElement]);
  const onPointerLeave = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetElement(event.currentTarget);
  }, [resetElement]);
  return { onPointerMove, onPointerLeave };
}

/** Adds a short shake class when an error appears or changes; never on first paint. */
export function useErrorShake(error: string | null | undefined): string {
  const [shaking, setShaking] = useState(false);
  const previous = useRef<string | null | undefined>(error);
  useEffect(() => {
    const changed = Boolean(error) && error !== previous.current;
    previous.current = error;
    if (!changed) return;
    setShaking(false);
    const hasFrame = typeof requestAnimationFrame === 'function';
    const frame = hasFrame ? requestAnimationFrame(() => setShaking(true)) : null;
    const startTimer = hasFrame ? null : setTimeout(() => setShaking(true), 16);
    const timer = setTimeout(() => setShaking(false), 420);
    return () => {
      if (frame != null) cancelAnimationFrame(frame);
      if (startTimer != null) clearTimeout(startTimer);
      clearTimeout(timer);
    };
  }, [error]);
  return shaking ? 'motion-shake' : '';
}

/** Timer icon that morphs between play and stop without swapping DOM nodes. */
export function TimerStateIcon({ active, size = 16 }: { active: boolean; size?: number }) {
  return (
    <svg
      className={`motion-timer-icon${active ? ' is-active' : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path className="motion-timer-icon__play" d="M8 5.2v13.6L19 12z" />
      <rect className="motion-timer-icon__stop" x="7" y="7" width="10" height="10" rx="2" />
    </svg>
  );
}

/**
 * Short success moment: a drawn check and a few theme-coloured particles.
 * Fire-and-forget DOM layer, capped at 900ms, skipped under reduced motion.
 */
export function celebrateSuccess(target?: Element | null, options?: { burst?: boolean }) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (typeof requestAnimationFrame !== 'function') return;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!document.body) return;
  const rect = target?.getBoundingClientRect?.();
  const x = rect && rect.width > 0 ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect && rect.height > 0 ? rect.top + rect.height / 2 : window.innerHeight / 2;
  const layer = document.createElement('div');
  layer.className = 'motion-celebrate';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.left = `${x}px`;
  layer.style.top = `${y}px`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'motion-success-check');
  svg.setAttribute('viewBox', '0 0 32 32');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M7 16.5l6.2 6.2L25 9.5');
  svg.appendChild(path);
  layer.appendChild(svg);
  if (options?.burst === false) {
    document.body.appendChild(layer);
    requestAnimationFrame(() => layer.classList.add('is-active'));
    window.setTimeout(() => layer.remove(), 900);
    return;
  }
  const particles = document.createElement('span');
  particles.className = 'motion-spark';
  for (let index = 0; index < 8; index += 1) {
    const piece = document.createElement('i');
    const angle = (Math.PI * 2 * index) / 8 + (index % 2 === 0 ? 0.18 : -0.18);
    const distance = index % 2 === 0 ? 46 : 34;
    piece.style.setProperty('--dx', `${(Math.cos(angle) * distance).toFixed(1)}px`);
    piece.style.setProperty('--dy', `${(Math.sin(angle) * distance - 10).toFixed(1)}px`);
    piece.style.setProperty('--rot', `${index % 2 === 0 ? 110 : -90}deg`);
    particles.appendChild(piece);
  }
  layer.appendChild(particles);
  document.body.appendChild(layer);
  requestAnimationFrame(() => layer.classList.add('is-active'));
  window.setTimeout(() => layer.remove(), 900);
}

/** Keeps the last value for a short dissolve when a field clears. */
export function useDissolveGhost(value: string, duration = 170) {
  const previous = useRef(value);
  const timerRef = useRef<number | null>(null);
  const [ghost, setGhost] = useState<{ text: string; id: number } | null>(null);

  useEffect(() => {
    const prior = previous.current;
    previous.current = value;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (prior && !value) {
      setGhost((current) => ({ text: prior, id: (current?.id ?? 0) + 1 }));
      timerRef.current = window.setTimeout(() => {
        setGhost(null);
        timerRef.current = null;
      }, duration);
    } else if (value) {
      setGhost(null);
    }
  }, [value, duration]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  return ghost;
}

/** Busy word with a light travelling shimmer in place of a plain label. */
export function ShimmerText({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`motion-shimmer-text${className ? ' ' + className : ''}`}>{children}</span>;
}

/** Keeps a toast mounted for its faster exit, then removes it. */
export function useToastPresence(open: boolean, exitMs = 170) {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const reduced =
      typeof window === 'undefined' ||
      (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') ||
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || exitMs <= 0) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, exitMs, mounted]);

  return { show: open || mounted, closing: !open && mounted };
}
/* ── Part six: eleven micro-interactions. Motion lives in app/motion.css. ── */

/**
 * Letter roll: each letter rolls up out of view and back in with a small
 * stagger. Desktop plays on hover (fine pointer); phone plays on press.
 * The accessible name stays the full label through aria-label.
 */
export function RollingLabel({ label, className = '' }: { label: string; className?: string }) {
  const chars = Array.from(label);
  return (
    <span className={`motion-roll-label${className ? ' ' + className : ''}`} aria-label={label}>
      {chars.map((char, index) => (
        <span
          key={`${char}-${index}`}
          className="motion-roll-char"
          aria-hidden="true"
          style={{ '--motion-roll-index': index } as CSSProperties}
        >
          {char === ' ' ? '\u00a0' : char}
        </span>
      ))}
    </span>
  );
}

/**
 * To sent: a clear check state shown only after a real request succeeds.
 * The check draws in, then the label stays settled until the surface resets.
 */
export function SentState({ label = 'Sent', className = '' }: { label?: string; className?: string }) {
  return (
    <span className={`motion-to-sent${className ? ' ' + className : ''}`} role="status">
      <svg className="motion-to-sent__check" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="8.25" />
        <path d="m6.2 10.2 2.5 2.5 5.2-5.3" />
      </svg>
      <span>{label}</span>
    </span>
  );
}

/**
 * Selection hop: returns true for a short beat after the active key changes,
 * so CSS can hop the active marker instead of jumping to its new place.
 */
export function useSelectionHop(activeKey: string | null | undefined): boolean {
  const first = useRef(true);
  const previous = useRef(activeKey);
  const [hop, setHop] = useState(false);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      previous.current = activeKey;
      return;
    }
    if (previous.current === activeKey) return;
    previous.current = activeKey;
    setHop(true);
    const timer = window.setTimeout(() => setHop(false), 440);
    return () => window.clearTimeout(timer);
  }, [activeKey]);

  return hop;
}

const CURSOR_RING_SELECTOR = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '.desk-nav-item',
  '.ins-object-row',
  '.meeting-row',
  '.job-file-row',
  '.vault-doc-toggle',
  '.incoming-page__item',
  '.team-member',
  '.today-period-board__task-row',
  '.calendar-day-rail button',
].join(',');

/**
 * Cursor ring: a soft ring opens around the pointer when it presses a control
 * and closes on release. Fine pointers only; hidden for reduced motion and on
 * touch. It is fixed and pointer-events none, so layout never moves.
 */
export function MotionCursorRing() {
  const ringRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const ring = ringRef.current;
    if (!ring) return;
    const fine = typeof window.matchMedia === 'function'
      ? window.matchMedia('(hover: hover) and (pointer: fine)')
      : null;
    const reduced = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    if (reduced?.matches || (fine && !fine.matches)) return;

    let active = false;
    const place = (event: PointerEvent) => {
      ring.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
    };
    const close = () => {
      active = false;
      ring.dataset.open = 'false';
    };
    const down = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const target = event.target instanceof Element ? event.target : null;
      const control = target?.closest(CURSOR_RING_SELECTOR) as HTMLElement | null;
      if (!control) return;
      if (control.matches(':disabled, [aria-disabled="true"]') || control.closest('[disabled]')) return;
      place(event);
      active = true;
      ring.dataset.open = 'true';
    };
    const move = (event: PointerEvent) => {
      if (active) place(event);
    };

    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', close, true);
    document.addEventListener('pointercancel', close, true);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', close, true);
      document.removeEventListener('pointercancel', close, true);
      window.removeEventListener('blur', close);
    };
  }, []);

  return <div ref={ringRef} className="motion-cursor-ring" data-open="false" aria-hidden="true" />;
}
