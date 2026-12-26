'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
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
  WALKTHROUGH_MISSING_EVENT,
  WALKTHROUGH_OFFER_EVENT,
  actionWalkthrough,
  advanceWalkthrough,
  backWalkthrough,
  beginWalkthrough,
  computePopoverPosition,
  currentWalkthroughStep,
  dropWalkthroughStep,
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
  type PopoverPlacement,
  type WalkthroughAction,
  type WalkthroughState,
} from '@/lib/help/walkthrough';
import { tutorials } from '@/lib/help/tutorials';
import '@/app/help/walkthrough.css';

const NICE_BEAT_MS = 650;
const DEFAULT_POPOVER = { width: 300, height: 148 };
const PREPARE_ATTEMPTS = 20;
/** Matches basePath in next.config.mjs. App hrefs stay internal below it. */
const BASE_PATH = '/app';

type SpotlightRect = { left: number; top: number; width: number; height: number };

type LayoutState = {
  spotlight: SpotlightRect | null;
  left: number;
  top: number;
  placement: PopoverPlacement;
  targetSelector: string | null;
};

const EMPTY_LAYOUT: LayoutState = {
  spotlight: null,
  left: 12,
  top: 12,
  placement: 'center',
  targetSelector: null,
};

type FoundTarget = { node: HTMLElement; selector: string };

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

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

function isVisible(node: HTMLElement): boolean {
  if (!node.isConnected) return false;
  const rect = node.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(node);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return true;
}

function queryAll<T extends HTMLElement = HTMLElement>(selector: string): T[] {
  try {
    return Array.from(document.querySelectorAll<T>(selector));
  } catch {
    return [];
  }
}

function findAny(selector: string): HTMLElement | null {
  return queryAll(selector).find(isVisible) ?? null;
}

function findTarget(selectors: string[]): FoundTarget | null {
  for (const selector of selectors) {
    const node = findAny(selector);
    if (node) return { node, selector };
  }
  return null;
}

function targetRect(node: HTMLElement | null): DOMRect | null {
  if (!node || !isVisible(node)) return null;
  const rect = node.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return rect;
}

function sameLayout(a: LayoutState, b: LayoutState): boolean {
  if (
    a.placement !== b.placement ||
    a.left !== b.left ||
    a.top !== b.top ||
    a.targetSelector !== b.targetSelector
  ) {
    return false;
  }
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

function pathnameOf(href: string): string {
  try {
    return new URL(href, 'https://app.dokkit.test').pathname || '/';
  } catch {
    return '/';
  }
}

/** Removes the basePath so an app href matches what usePathname reports. */
function stripBase(pathname: string): string {
  if (pathname === BASE_PATH) return '/';
  if (pathname.startsWith(`${BASE_PATH}/`)) return pathname.slice(BASE_PATH.length) || '/';
  return pathname || '/';
}

/** Adds the basePath for a full browser navigation. */
function withBase(pathname: string): string {
  if (pathname === '/') return BASE_PATH;
  if (pathname.startsWith(`${BASE_PATH}/`) || pathname === BASE_PATH) return pathname;
  return `${BASE_PATH}${pathname.startsWith('/') ? '' : '/'}${pathname}`;
}

function routeMatches(pathname: string, route: string): boolean {
  const clean = (pathname.split('?')[0].split('#')[0] || '/').replace(/\/+$/, '') || '/';
  const target = (route.split('?')[0].split('#')[0] || '/').replace(/\/+$/, '') || '/';
  return clean === target;
}

const IGNORED_PARAMS = new Set(['walkthrough', 'wstep', 'coach']);

/** True when the current query already carries the params the step href asks for. */
function queryMatchesHref(currentSearch: string, href: string): boolean {
  const want = new URL(href, 'https://app.dokkit.test').searchParams;
  const have = new URLSearchParams(currentSearch);
  for (const [key, value] of want.entries()) {
    if (IGNORED_PARAMS.has(key)) continue;
    if (have.get(key) !== value) return false;
  }
  for (const key of have.keys()) {
    if (IGNORED_PARAMS.has(key) || want.has(key)) continue;
    // A preloaded capture draft is fine when the step opens Capture.
    if (key === 'draft' && want.get('capture') === '1') continue;
    return false;
  }
  return true;
}

function onEntityDetail(pathname: string, entity: 'meeting' | 'job'): boolean {
  const base = entity === 'meeting' ? '/meetings/' : '/jobs/';
  return pathname.startsWith(base) && pathname.length > base.length;
}

function findEntityLink(entity: 'meeting' | 'job'): string | null {
  const selectors =
    entity === 'meeting'
      ? ['a[data-walkthrough="meeting-row"]', 'a[href^="/meetings/"]']
      : ['a[data-walkthrough="job-row"]', 'a[href^="/jobs/"]'];
  for (const selector of selectors) {
    const link = queryAll<HTMLAnchorElement>(selector).find(
      (node) => isVisible(node) && Boolean(node.getAttribute('href')),
    );
    if (link) return link.getAttribute('href');
  }
  return null;
}

function scrollableAncestor(node: HTMLElement): HTMLElement | null {
  let el = node.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

function scrollTargetIntoView(node: HTMLElement, block: 'center' | 'start', topOffset = 12) {
  try {
    node.scrollIntoView({ block, inline: 'nearest', behavior: 'auto' });
  } catch {
    // Older WebViews: fall through to the manual adjustment.
  }
  if (block !== 'start') return;
  const rect = node.getBoundingClientRect();
  const delta = rect.top - topOffset;
  if (Math.abs(delta) <= 1) return;
  const scroller = scrollableAncestor(node);
  if (scroller) scroller.scrollTop += delta;
  else window.scrollBy(0, delta);
}

/**
 * Guided walkthrough overlay for the Help tutorials.
 *
 * Every step opens its own screen and reveals the control it names before the
 * overlay appears. The spotlight sits on the real control and is re-measured
 * every frame. The dim layer and spotlight never take pointer events, so taps
 * and scrolling pass through to the app. The popover sits in free space and
 * never covers the control; when there is no free space it docks as a compact
 * bar and the target scrolls to the other half of the screen.
 */
export default function WalkthroughHost() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [walk, setWalk] = useState<WalkthroughState>(IDLE_WALKTHROUGH);
  const [offer, setOffer] = useState<'pending' | null>(null);
  const [dialogOpen, setDialogOpen] = useState(true);
  const [layout, setLayout] = useState<LayoutState>(EMPTY_LAYOUT);
  const [mounted, setMounted] = useState(false);
  const [readyKey, setReadyKey] = useState('');
  const [prepareTick, setPrepareTick] = useState(0);

  const walkRef = useRef<WalkthroughState>(IDLE_WALKTHROUGH);
  const progressRef = useRef<ProgressMap>({});
  const userIdRef = useRef<string | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);
  const wasActiveRef = useRef(false);
  const lastStepKeyRef = useRef('');
  const preparedKeyRef = useRef('');
  const prepareTokenRef = useRef(0);
  const dockScrolledKeyRef = useRef('');
  const focusStepKeyRef = useRef('');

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

  // Keep progress in sync when the walkthrough finishes on its own.
  useEffect(() => {
    if (walk.status === 'done' && walk.slug) {
      markAllStepsSaved(walk.slug, walk.completed);
    }
  }, [walk.status, walk.slug, walk.completed, markAllStepsSaved]);

  const activeStep = useMemo(() => currentWalkthroughStep(walk), [walk]);
  const isActive =
    walk.status === 'running' || walk.status === 'done' || walk.status === 'paused';
  const overlayVisible = walk.status === 'running' || walk.status === 'done';
  const baseStepKey =
    walk.status === 'running' && activeStep ? `${walk.slug}:${activeStep.stepId}` : '';
  const stepKey = walk.status === 'running' && activeStep
    ? `${walk.slug}:${activeStep.stepId}:${walk.beat ? 'beat' : 'step'}`
    : '';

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
      const target = findTarget(step.targets)?.node ?? null;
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

  // Navigate for real and reveal the target before showing the step.
  useEffect(() => {
    if (walk.status !== 'running' || !activeStep) return;
    const step = activeStep;
    const key = `${step.slug}:${step.stepId}`;
    if (preparedKeyRef.current === key) return;

    setReadyKey('');
    const token = ++prepareTokenRef.current;
    let cancelled = false;
    const stale = () => cancelled || token !== prepareTokenRef.current;

    async function run() {
      let navigations = 0;
      let reloads = 0;
      for (let attempt = 0; attempt < PREPARE_ATTEMPTS; attempt += 1) {
        if (stale()) return;
        const current = walkRef.current;
        const currentStep = currentWalkthroughStep(current);
        if (!currentStep || currentStep.stepId !== step.stepId) return;

        // Close overlays that hide the target, then reveal the named control.
        for (const selector of step.close) {
          const node = findAny(selector);
          if (node) {
            node.click();
            await wait(120);
            if (stale()) return;
          }
        }
        for (const rule of step.ensure) {
          if (!findAny(rule.missing)) {
            const node = findAny(rule.click);
            if (node && !(node instanceof HTMLButtonElement && node.disabled)) {
              node.click();
              await wait(300);
              if (stale()) return;
            }
          }
        }

        // The step is ready only when its revealed pieces and target exist.
        const ensured = step.ensure.every((rule) => Boolean(findAny(rule.missing)));
        let found = ensured ? findTarget(step.targets) : null;
        if (!found && ensured && step.reveal.length > 0) {
          for (const selector of step.reveal) {
            if (findTarget(step.targets)) {
              found = findTarget(step.targets);
              break;
            }
            const node = findAny(selector);
            if (node && !(node instanceof HTMLButtonElement && node.disabled)) {
              node.click();
              await wait(240);
              if (stale()) return;
            }
          }
          if (!found) found = findTarget(step.targets);
        }

        if (found) {
          scrollTargetIntoView(found.node, 'center');
          await wait(120);
          if (stale()) return;
          const again = findTarget(step.targets);
          if (again) {
            preparedKeyRef.current = key;
            focusStepKeyRef.current = '';
            setReadyKey(key);
            return;
          }
        }
        if (stale()) return;

        // Not on screen: open the step's screen, or re-open it cleanly.
        const href = step.href;
        const targetPath = stripBase(pathnameOf(href));
        const here = stripBase(window.location.pathname);
        let navHref: string | null = null;

        if (step.openEntity) {
          if (!onEntityDetail(here, step.openEntity)) {
            if (!routeMatches(here, targetPath)) navHref = href;
            else {
              const link = findEntityLink(step.openEntity);
              navHref = link ? stripBase(pathnameOf(link)) : null;
            }
          }
        } else if (!routeMatches(here, targetPath)) {
          navHref = href;
        } else if (attempt >= 4 && !queryMatchesHref(window.location.search, href)) {
          // Keep typed capture text: only reopen the query URL when the sheet
          // has nothing to work with.
          const captureInput = queryAll<HTMLTextAreaElement>('[data-walkthrough="capture-input"]')[0];
          const hasTypedCapture = Boolean(captureInput && captureInput.value.trim());
          if (!hasTypedCapture) navHref = href;
        }

        if (navHref) {
          navigations += 1;
          const internal = stripBase(pathnameOf(navHref) === '/' ? '/' : pathnameOf(navHref));
          const search = (() => {
            try {
              return new URL(navHref, 'https://app.dokkit.test').search;
            } catch {
              return '';
            }
          })();
          const internalHref = `${internal}${search}`;
          if (routeMatches(here, internal)) {
            // Same route, new query or reopened sheet: remount the screen.
            if (reloads < 1) {
              reloads += 1;
              window.location.assign(
                withWalkthroughUrl(withBase(internalHref), step.slug, step.stepId),
              );
              return;
            }
          } else {
            router.push(withWalkthroughUrl(internalHref, step.slug, step.stepId));
          }
          await wait(450);
        } else {
          await wait(220);
        }
      }

      if (stale()) return;
      // Drop the step cleanly: never leave a popover pointing at nothing.
      console.warn(
        `[walkthrough] target missing for ${step.slug}.${step.stepId}; dropping the step`,
        { targets: step.targets },
      );
      try {
        window.dispatchEvent(
          new CustomEvent(WALKTHROUGH_MISSING_EVENT, {
            detail: { slug: step.slug, stepId: step.stepId, targets: step.targets },
          }),
        );
      } catch {
        // Older WebViews: the console log is enough.
      }
      preparedKeyRef.current = `dropped:${key}`;
      setWalkState(dropWalkthroughStep(walkRef.current));
    }

    void run();
    return () => {
      cancelled = true;
      prepareTokenRef.current += 1;
    };
  }, [walk.status, baseStepKey, prepareTick, router, setWalkState]);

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
      const fallback = step ? (findTarget(step.targets)?.node ?? null) : null;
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

  // Remember where focus was before the walkthrough took over.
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

  // On a ready step, move focus to the popover unless the target itself is a
  // typing field (then keep the caret where the person types).
  useEffect(() => {
    if (walk.status !== 'running' || !readyKey || readyKey !== baseStepKey) return;
    if (focusStepKeyRef.current === stepKey) return;
    focusStepKeyRef.current = stepKey;
    const step = currentWalkthroughStep(walkRef.current);
    const target = step ? findTarget(step.targets)?.node : null;
    const active = document.activeElement;
    const typingTarget =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target && active instanceof HTMLElement && target.contains(active));
    if (typingTarget) return;
    popoverRef.current?.focus({ preventScroll: true });
  }, [walk.status, readyKey, baseStepKey, stepKey]);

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

  // Measure the target and popover every frame while the step is shown, and
  // keep the spotlight on the real element through scroll, resize, rotation
  // and the on-screen keyboard.
  useEffect(() => {
    if (walk.status !== 'running' || readyKey !== baseStepKey) return;
    let cancelled = false;
    let raf = 0;
    let missingSince = 0;

    function measure() {
      if (cancelled) return;
      const step = currentWalkthroughStep(walkRef.current);
      const found = step ? findTarget(step.targets) : null;
      const rect = targetRect(found?.node ?? null);
      const popoverEl = popoverRef.current;
      const pop = popoverEl
        ? { width: popoverEl.offsetWidth || DEFAULT_POPOVER.width, height: popoverEl.offsetHeight || DEFAULT_POPOVER.height }
        : DEFAULT_POPOVER;
      const safeArea = safeAreaInsets(probeRef.current);
      const pos = computePopoverPosition({
        target: rect,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        popover: pop,
        safeArea,
      });

      // Docked in a compact bar: put the target in the top half, clear of it.
      if (rect && found && pos.placement === 'dock-bottom' && rect.bottom > pos.top - 8) {
        if (dockScrolledKeyRef.current !== baseStepKey) {
          dockScrolledKeyRef.current = baseStepKey;
          scrollTargetIntoView(found.node, 'start', safeArea.top + 12);
        }
      }

      const spotlight = rect
        ? {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          }
        : null;
      const next: LayoutState = {
        spotlight,
        left: pos.left,
        top: pos.top,
        placement: pos.placement,
        targetSelector: found?.selector ?? null,
      };
      setLayout((prev) => (sameLayout(prev, next) ? prev : next));

      // The target vanished (for example, a sheet was closed): prepare again.
      if (!found) {
        if (!missingSince) missingSince = Date.now();
        if (Date.now() - missingSince > 400) {
          preparedKeyRef.current = '';
          setReadyKey('');
          setPrepareTick((tick) => tick + 1);
          return;
        }
      } else {
        missingSince = 0;
      }

      raf = window.requestAnimationFrame(measure);
    }

    raf = window.requestAnimationFrame(measure);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [walk.status, readyKey, baseStepKey]);

  // Reset the dock-scroll flag for each step.
  useEffect(() => {
    dockScrolledKeyRef.current = '';
  }, [baseStepKey]);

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
  const showDone = walk.status === 'done' && Boolean(activeStep);
  const showStep =
    walk.status === 'running' &&
    Boolean(activeStep) &&
    readyKey === baseStepKey &&
    Boolean(layout.spotlight);

  const tutorialNumber = activeStep
    ? tutorials.find((tutorial) => tutorial.slug === walk.slug)?.number ?? ''
    : '';
  const spotlight = layout.spotlight;

  if (!showOffer && !showDone && !showStep) return null;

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

      {showDone ? (
        <>
          <div className="walkthrough-scrim" aria-hidden="true" />
          <div
            className="walkthrough-popover walkthrough-popover--done"
            data-walkthrough-popover
            data-walkthrough-done
            data-placement="center"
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
        </>
      ) : null}

      {showStep && spotlight && activeStep ? (
        <>
          <div
            className="walkthrough-spotlight"
            data-walkthrough-spotlight
            data-walkthrough-target={layout.targetSelector ?? undefined}
            aria-hidden="true"
            style={{
              left: `${spotlight.left}px`,
              top: `${spotlight.top}px`,
              width: `${spotlight.width}px`,
              height: `${spotlight.height}px`,
            }}
          />
          <div
            className="walkthrough-popover"
            data-walkthrough-popover
            data-walkthrough-step={activeStep.stepId}
            data-placement={layout.placement}
            data-walkthrough-target={layout.targetSelector ?? undefined}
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
        </>
      ) : null}
    </div>
  );

  return createPortal(content, document.body);
}

function withWalkthroughUrl(href: string, slug: string, stepId: string): string {
  const hashIndex = href.indexOf('#');
  const base = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : '';
  const [path, query = ''] = base.split('?');
  const params = new URLSearchParams(query);
  params.set('walkthrough', slug);
  params.set('wstep', stepId);
  return `${path}?${params.toString()}${hash}`;
}

