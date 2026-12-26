'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import {
  loadTutorialProgress,
  markStepDone,
  type ProgressMap,
} from '@/lib/help/progress';
import { recordPendingCompletion, HELP_ACTIVITY_EVENT } from '@/lib/help/activity';
import {
  IDLE_WALKTHROUGH,
  WALKTHROUGH_ACTION_EVENT,
  WALKTHROUGH_OFFER_EVENT,
  actionWalkthrough,
  advanceWalkthrough,
  backWalkthrough,
  beginWalkthrough,
  computePopoverPosition,
  currentWalkthroughStep,
  finishBeatWalkthrough,
  isWalkthroughComplete,
  readActiveWalkthrough,
  readWalkthroughOffer,
  readWalkthroughParams,
  saveActiveWalkthrough,
  settleWalkthroughOffer,
  skipWalkthrough,
  syncWalkthroughPath,
  walkthroughSteps,
  type WalkthroughAction,
  type WalkthroughState,
} from '@/lib/help/walkthrough';
import { tutorials } from '@/lib/help/tutorials';
import '@/app/help/walkthrough.css';

const NICE_BEAT_MS = 650;
const DEFAULT_POPOVER = { width: 300, height: 148 };

type SpotlightRect = { left: number; top: number; width: number; height: number };

type LayoutState = {
  spotlight: SpotlightRect | null;
  left: number;
  top: number;
  placement: 'top' | 'bottom' | 'center';
};

const EMPTY_LAYOUT: LayoutState = { spotlight: null, left: 12, top: 12, placement: 'center' };

function safeAreaInsets(probe: HTMLElement | null) {
  if (!probe || typeof window === 'undefined') {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const style = window.getComputedStyle(probe);
  const num = (value: string) => {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return {
    top: num(style.paddingTop),
    right: num(style.paddingRight),
    bottom: num(style.paddingBottom),
    left: num(style.paddingLeft),
  };
}

function findTarget(selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    let node: HTMLElement | null = null;
    try {
      node = document.querySelector<HTMLElement>(selector);
    } catch {
      node = null;
    }
    if (!node) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return node;
  }
  return null;
}

function targetRect(node: HTMLElement | null): DOMRect | null {
  if (!node) return null;
  const rect = node.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  if (rect.bottom < 0 || rect.top > window.innerHeight) return null;
  return rect;
}

function sameLayout(a: LayoutState, b: LayoutState): boolean {
  if (a.placement !== b.placement || a.left !== b.left || a.top !== b.top) return false;
  if (!a.spotlight !== !b.spotlight) return false;
  if (!a.spotlight || !b.spotlight) return true;
  return (
    a.spotlight.left === b.spotlight.left &&
    a.spotlight.top === b.spotlight.top &&
    a.spotlight.width === b.spotlight.width &&
    a.spotlight.height === b.spotlight.height
  );
}

function flattenProgress(map: ProgressMap, slug: string): string[] {
  return Object.keys(map[slug] ?? {});
}

function hasBlockingDialog(): boolean {
  if (typeof document === 'undefined') return false;
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  return Array.from(dialogs).some((node) => !node.hasAttribute('data-walkthrough-popover'));
}

/**
 * Guided walkthrough overlay for the Help tutorials.
 *
 * The dim layer never takes pointer events, so the highlighted control still
 * receives the tap the tutorial asks for. The popover sits near the target,
 * moves to the other side when it would cover it, and clamps to the safe area.
 */
export default function WalkthroughHost() {
  const pathname = usePathname() || '/';
  const [walk, setWalk] = useState<WalkthroughState>(IDLE_WALKTHROUGH);
  const [offer, setOffer] = useState<'pending' | null>(null);
  const [dialogOpen, setDialogOpen] = useState(true);
  const [layout, setLayout] = useState<LayoutState>(EMPTY_LAYOUT);
  const [mounted, setMounted] = useState(false);

  const walkRef = useRef<WalkthroughState>(IDLE_WALKTHROUGH);
  const progressRef = useRef<ProgressMap>({});
  const userIdRef = useRef<string | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);
  const wasActiveRef = useRef(false);
  const lastStepKeyRef = useRef('');

  const setWalkState = useCallback((next: WalkthroughState) => {
    if (next === walkRef.current) return;
    walkRef.current = next;
    setWalk(next);
    saveActiveWalkthrough(next);
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  const markStepSaved = useCallback((slug: string, stepId: string) => {
    const userId = userIdRef.current;
    if (!userId) {
      recordPendingCompletion({ slug, stepId, at: new Date().toISOString() });
      return;
    }
    void markStepDone(userId, slug, stepId).catch(() => {
      // Keep the completion for the next visit rather than losing it offline.
      recordPendingCompletion({ slug, stepId, at: new Date().toISOString() });
    });
  }, []);

  const markAllStepsSaved = useCallback(
    (slug: string, completed: string[]) => {
      for (const step of walkthroughSteps(slug)) {
        if (!completed.includes(step.stepId)) markStepSaved(slug, step.stepId);
      }
    },
    [markStepSaved],
  );

  // Load the account's completed steps, then start from the URL or resume a
  // paused walkthrough saved for this tab.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const uid = data.session?.user?.id ?? null;
        if (cancelled) return;
        userIdRef.current = uid;
        if (uid) {
          try {
            progressRef.current = await loadTutorialProgress(uid);
          } catch {
            progressRef.current = {};
          }
        }
      } catch {
        // The walkthrough still works without saved progress.
      }
      if (cancelled) return;

      const params = readWalkthroughParams(window.location.search);
      if (params) {
        const completed = flattenProgress(progressRef.current, params.slug);
        setWalkState(
          beginWalkthrough(params.slug, {
            startStepId: params.stepId,
            completed,
          }),
        );
        return;
      }
      const active = readActiveWalkthrough();
      if (active && (active.status === 'running' || active.status === 'paused' || active.status === 'done')) {
        setWalkState(syncWalkthroughPath(active, window.location.pathname));
      }
      if (readWalkthroughOffer() === 'pending') setOffer('pending');
    })();
    return () => {
      cancelled = true;
    };
  }, [setWalkState]);

  // Follow the current screen: start from Try it links, pause when leaving.
  useEffect(() => {
    const params = readWalkthroughParams(window.location.search);
    if (params) {
      const current = walkRef.current;
      const sameStep =
        current.slug === params.slug &&
        (!params.stepId || currentWalkthroughStep(current)?.stepId === params.stepId);
      if (!sameStep || current.status === 'skipped') {
        const completed = flattenProgress(progressRef.current, params.slug);
        setWalkState(
          beginWalkthrough(params.slug, {
            startStepId: params.stepId,
            completed,
          }),
        );
      }
      return;
    }
    const current = walkRef.current;
    if (current.status === 'running' || current.status === 'paused') {
      setWalkState(syncWalkthroughPath(current, pathname));
    }
  }, [pathname, setWalkState]);

  // Keep progress in sync when the walkthrough finishes.
  useEffect(() => {
    if (walk.status === 'done' && walk.slug) {
      markAllStepsSaved(walk.slug, walk.completed);
    }
  }, [walk.status, walk.slug, walk.completed, markAllStepsSaved]);

  const activeStep = useMemo(() => currentWalkthroughStep(walk), [walk]);
  const isActive =
    walk.status === 'running' || walk.status === 'done' || walk.status === 'paused';
  const overlayVisible = walk.status === 'running' || walk.status === 'done';

  const applyAction = useCallback(
    (action: WalkthroughAction) => {
      const current = walkRef.current;
      const next = actionWalkthrough(current, action);
      if (next === current) return;
      const step = currentWalkthroughStep(current);
      if (step) markStepSaved(current.slug, step.stepId);
      setWalkState(next);
    },
    [markStepSaved, setWalkState],
  );

  // Real actions: safe DOM actions, Help activity signals and text input.
  useEffect(() => {
    if (walk.status !== 'running') return;
    function onWalkthroughAction(event: Event) {
      const kind = (event as CustomEvent<{ kind?: string }>).detail?.kind;
      if (!kind) return;
      applyAction(kind as WalkthroughAction);
    }
    function onHelpActivity(event: Event) {
      const kind = (event as CustomEvent<{ kind?: string; recorded?: boolean }>).detail?.kind;
      if (kind === 'capture' || kind === 'meeting' || kind === 'job') applyAction(kind);
    }
    function onInput(event: Event) {
      const current = walkRef.current;
      const step = currentWalkthroughStep(current);
      if (!step || !step.actions.includes('text')) return;
      const target = findTarget(step.targets);
      const input =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
          ? target
          : event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
            ? event.target
            : null;
      if (input && input.value.trim().length > 0) applyAction('text');
    }
    window.addEventListener(WALKTHROUGH_ACTION_EVENT, onWalkthroughAction);
    window.addEventListener(HELP_ACTIVITY_EVENT, onHelpActivity);
    document.addEventListener('input', onInput, true);
    // Capture may already be open when the walkthrough starts (Try it on the
    // open step). Treat an open Capture sheet as the real open action.
    const startingStep = currentWalkthroughStep(walkRef.current);
    if (
      startingStep?.actions.includes('capture-open') &&
      document.querySelector('[data-walkthrough="capture-input"]')
    ) {
      applyAction('capture-open');
    }
    return () => {
      window.removeEventListener(WALKTHROUGH_ACTION_EVENT, onWalkthroughAction);
      window.removeEventListener(HELP_ACTIVITY_EVENT, onHelpActivity);
      document.removeEventListener('input', onInput, true);
    };
  }, [walk.status, applyAction]);

  // The short "Nice" beat after a real action.
  useEffect(() => {
    if (!walk.beat) return;
    const timer = window.setTimeout(() => {
      setWalkState(finishBeatWalkthrough(walkRef.current));
    }, NICE_BEAT_MS);
    return () => window.clearTimeout(timer);
  }, [walk.beat, setWalkState]);

  const completeStepAndSave = useCallback(() => {
    const current = walkRef.current;
    if (current.status !== 'running') return;
    const step = currentWalkthroughStep(current);
    if (step) markStepSaved(current.slug, step.stepId);
    setWalkState(advanceWalkthrough(current));
  }, [markStepSaved, setWalkState]);

  const goBack = useCallback(() => {
    const current = walkRef.current;
    if (current.status !== 'running') return;
    setWalkState(backWalkthrough(current));
  }, [setWalkState]);

  const closeWalkthrough = useCallback(() => {
    const current = walkRef.current;
    if (current.status === 'idle' || current.status === 'skipped') return;
    // Skipping or finishing closes the overlay; completed steps stay saved.
    if (current.status === 'done' || isWalkthroughComplete(current.slug, current.completed)) {
      setWalkState({ ...current, status: 'skipped', beat: false });
      saveActiveWalkthrough(null);
    } else {
      setWalkState({ ...skipWalkthrough(current) });
    }
    const step = currentWalkthroughStep(current);
    window.setTimeout(() => {
      const previous = previousFocusRef.current;
      const fallback = step ? findTarget(step.targets) : null;
      const target =
        previous && previous.isConnected && previous !== document.body
          ? previous
          : fallback;
      if (target && target.isConnected) {
        try {
          target.focus({ preventScroll: true });
        } catch {
          // Ignore focus failures on older WebViews.
        }
      }
    }, 0);
  }, [setWalkState]);

  // Remember where focus was before the walkthrough took over, and move it to
  // the popover when a new step opens.
  useEffect(() => {
    const wasActive = wasActiveRef.current;
    const nowActive = isActive;
    if (nowActive && !wasActive) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && !active.hasAttribute('data-walkthrough-popover')) {
        previousFocusRef.current = active;
      }
    }
    wasActiveRef.current = nowActive;
  }, [isActive]);

  const stepKey = walk.status === 'running' && activeStep
    ? `${walk.slug}:${activeStep.stepId}:${walk.beat ? 'beat' : 'step'}`
    : '';

  useEffect(() => {
    if (walk.status !== 'running') return;
    if (stepKey === lastStepKeyRef.current) return;
    lastStepKeyRef.current = stepKey;
    const step = currentWalkthroughStep(walkRef.current);
    if (step) {
      const target = findTarget(step.targets);
      if (target) {
        const rect = target.getBoundingClientRect();
        if (rect.top < 0 || rect.bottom > window.innerHeight) {
          try {
            target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          } catch {
            // Ignore scroll failures.
          }
        }
      }
    }
    if (!walk.beat) {
      popoverRef.current?.focus({ preventScroll: true });
    }
  }, [stepKey, walk.status, walk.beat]);

  // Keyboard: Esc closes, arrows move; typing fields keep their arrow keys.
  useEffect(() => {
    if (walk.status !== 'running' && walk.status !== 'done') return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        Boolean(target) &&
        (target!.tagName === 'INPUT' ||
          target!.tagName === 'TEXTAREA' ||
          target!.tagName === 'SELECT' ||
          target!.isContentEditable);
      if (event.key === 'Escape') {
        event.preventDefault();
        closeWalkthrough();
        return;
      }
      if (typing) return;
      if (event.key === 'ArrowRight') {
        if (walkRef.current.status === 'done') return;
        event.preventDefault();
        if (walkRef.current.beat) {
          setWalkState(finishBeatWalkthrough(walkRef.current));
        } else {
          completeStepAndSave();
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goBack();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [walk.status, closeWalkthrough, completeStepAndSave, goBack, setWalkState]);

  // Position the spotlight and popover near the current target and keep them
  // there through scroll, rotation and layout changes.
  useEffect(() => {
    if (!overlayVisible || walk.status !== 'running') return;
    let cancelled = false;
    function update() {
      if (cancelled) return;
      const step = currentWalkthroughStep(walkRef.current);
      const popoverEl = popoverRef.current;
      const target = step ? findTarget(step.targets) : null;
      const rect = targetRect(target);
      const safeArea = safeAreaInsets(probeRef.current);
      const pop = popoverEl
        ? { width: popoverEl.offsetWidth || DEFAULT_POPOVER.width, height: popoverEl.offsetHeight || DEFAULT_POPOVER.height }
        : DEFAULT_POPOVER;
      const pos = computePopoverPosition({
        target: rect,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        popover: pop,
        safeArea,
      });
      const spotlight = rect
        ? {
            left: Math.max(0, rect.left - 8),
            top: Math.max(0, rect.top - 8),
            width: Math.min(window.innerWidth, rect.width + 16),
            height: Math.min(window.innerHeight, rect.height + 16),
          }
        : null;
      const next: LayoutState = { spotlight, left: pos.left, top: pos.top, placement: pos.placement };
      setLayout((prev) => (sameLayout(prev, next) ? prev : next));
    }
    update();
    const interval = window.setInterval(update, 150);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.addEventListener('scroll', update, true);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [overlayVisible, walk.status, stepKey]);

  // The welcome queues the one-time offer while Today is already mounted.
  useEffect(() => {
    function onOfferQueued() {
      if (readWalkthroughOffer() === 'pending') setOffer('pending');
    }
    window.addEventListener(WALKTHROUGH_OFFER_EVENT, onOfferQueued);
    return () => window.removeEventListener(WALKTHROUGH_OFFER_EVENT, onOfferQueued);
  }, []);

  useEffect(() => {
    if (offer !== 'pending') return;
    const check = () => setDialogOpen(hasBlockingDialog());
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [offer]);

  const startWalkthroughFromOffer = useCallback(() => {
    settleWalkthroughOffer('started');
    setOffer(null);
    const slug = tutorials[0]?.slug;
    if (!slug) return;
    const completed = Object.keys(progressRef.current[slug] ?? {});
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setWalkState(beginWalkthrough(slug, { completed }));
  }, [setWalkState]);

  const dismissOffer = useCallback(() => {
    settleWalkthroughOffer('dismissed');
    setOffer(null);
  }, []);

  if (!mounted) return null;

  const showOffer =
    offer === 'pending' &&
    dialogOpen === false &&
    (pathname === '/' || pathname === '') &&
    !isActive;

  const tutorialNumber = activeStep
    ? tutorials.find((tutorial) => tutorial.slug === walk.slug)?.number ?? ''
    : '';
  const spotlight = layout.spotlight;
  const showDone = walk.status === 'done';

  if (!showOffer && !(overlayVisible && activeStep)) return null;

  const content = (
    <div className="walkthrough-layer" data-walkthrough-overlay>
      <div ref={probeRef} className="walkthrough-safe-probe" aria-hidden="true" />

      {showOffer ? (
        <section
          className="walkthrough-offer"
          role="dialog"
          aria-label="Guided walkthrough"
          data-walkthrough-offer
        >
          <p className="walkthrough-offer__kicker">Guided tour</p>
          <p className="walkthrough-offer__text">
            Want a hand? I can walk you through your first capture on the real screen.
          </p>
          <div className="walkthrough-offer__actions">
            <button type="button" className="walkthrough-btn walkthrough-btn--primary" onClick={startWalkthroughFromOffer}>
              Show me
            </button>
            <button type="button" className="walkthrough-btn" onClick={dismissOffer}>
              Not now
            </button>
          </div>
        </section>
      ) : null}

      {overlayVisible && activeStep ? (
        <>
          {spotlight ? (
            <div
              className="walkthrough-spotlight"
              data-walkthrough-spotlight
              aria-hidden="true"
              style={{
                left: `${spotlight.left}px`,
                top: `${spotlight.top}px`,
                width: `${spotlight.width}px`,
                height: `${spotlight.height}px`,
              }}
            />
          ) : (
            <div className="walkthrough-scrim" aria-hidden="true" />
          )}

          {showDone ? (
            <div
              className="walkthrough-popover walkthrough-popover--done"
              data-walkthrough-popover
              data-walkthrough-done
              role="dialog"
              aria-modal="false"
              aria-label="Walkthrough complete"
              tabIndex={-1}
              ref={popoverRef}
              style={{ left: `${layout.left}px`, top: `${layout.top}px` }}
            >
              <p className="walkthrough-popover__kicker">Tutorial {tutorialNumber} done</p>
              <p className="walkthrough-popover__text" role="status">
                Nice. You finished this walkthrough.
              </p>
              <div className="walkthrough-popover__actions">
                <button type="button" className="walkthrough-btn walkthrough-btn--primary" onClick={closeWalkthrough}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            <div
              className="walkthrough-popover"
              data-walkthrough-popover
              data-walkthrough-step={activeStep.stepId}
              data-placement={layout.placement}
              role="dialog"
              aria-modal="false"
              aria-label={`Walkthrough step ${activeStep.index + 1} of ${activeStep.total}`}
              tabIndex={-1}
              ref={popoverRef}
              style={{ left: `${layout.left}px`, top: `${layout.top}px` }}
            >
              <p className="walkthrough-popover__kicker">
                Tutorial {tutorialNumber} · {activeStep.index + 1} of {activeStep.total}
              </p>
              {walk.beat ? (
                <p className="walkthrough-popover__text walkthrough-popover__nice" role="status">
                  Nice.
                </p>
              ) : (
                <p className="walkthrough-popover__text">{activeStep.instruction}</p>
              )}
              <div className="walkthrough-popover__actions">
                <button
                  type="button"
                  className="walkthrough-btn"
                  onClick={goBack}
                  disabled={activeStep.index === 0 || walk.beat}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="walkthrough-btn walkthrough-btn--primary"
                  onClick={() => {
                    if (walkRef.current.beat) setWalkState(finishBeatWalkthrough(walkRef.current));
                    else completeStepAndSave();
                  }}
                  disabled={walk.beat}
                >
                  Next
                </button>
                <button type="button" className="walkthrough-btn walkthrough-btn--skip" onClick={closeWalkthrough}>
                  Skip
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );

  return createPortal(content, document.body);
}
