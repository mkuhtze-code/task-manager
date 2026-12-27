/**
 * Guided walkthrough engine for the Help tutorials.
 *
 * The six tutorials keep their exact content and order in `tutorials.ts`. This
 * module adds the interactive layer: one short instruction per step, the real
 * element on the screen to highlight, and the safe action that advances the
 * step when it happens. Everything here is pure so it can be tested without a
 * browser; DOM work stays in `components/help/WalkthroughHost.tsx`.
 */

import { getTutorial, tutorials } from './tutorials';

export type WalkthroughAction =
  | 'capture-open'
  | 'text'
  | 'capture'
  | 'dial-open'
  | 'dial-turn'
  | 'task-start'
  | 'task-done'
  | 'meeting'
  | 'job'
  | 'calendar-view'
  | 'calendar-day';

export type WalkthroughStepDef = {
  slug: string;
  stepId: string;
  /** The screen where this step happens. */
  route: string;
  /** Full screen address (path and query) the walkthrough opens for the step. */
  href: string;
  /** One short sentence that names the exact control. */
  instruction: string;
  /** CSS selectors to try in order for the spotlight target. */
  targets: string[];
  /** Real actions that safely advance this step. */
  actions: WalkthroughAction[];
  /** Selectors to click when the target is missing: opens a sheet, menu or tab. */
  reveal: string[];
  /** Selectors to click first if they exist: closes an overlay over the screen. */
  close: string[];
  /** Click `click` while `missing` is absent (for example, open review first). */
  ensure: Array<{ missing: string; click: string }>;
  /** Open the first record of this type from its list before showing the step. */
  openEntity?: 'meeting' | 'job';
};

export type WalkthroughStep = WalkthroughStepDef & {
  index: number;
  total: number;
  title: string;
};

type StepSpec = {
  instruction: string;
  /** Screen to open, including query params that open a sheet or preload text. */
  href: string;
  targets?: string[];
  actions?: WalkthroughAction[];
  reveal?: string[];
  close?: string[];
  ensure?: Array<{ missing: string; click: string }>;
  openEntity?: 'meeting' | 'job';
};

const CAPTURE_DRAFT =
  'Call Henderson about the roof quote tomorrow at 9. Shopping list: screws, flashing, sealant. Remind me to invoice the Taylor job Friday.';
const CAPTURE_HREF = `/?capture=1&draft=${encodeURIComponent(CAPTURE_DRAFT)}`;
const JOB_CAPTURE_DRAFT =
  'Kitchen renovation — 12 Rata Street, measure and quote Thursday, client Sarah';
const JOB_CAPTURE_HREF = `/?capture=1&draft=${encodeURIComponent(JOB_CAPTURE_DRAFT)}`;
const MEETING_ADD_HREF = `/meetings?new=1&draft=${encodeURIComponent('Call Sarah about the leak at 14 Elm tomorrow 10am')}`;
const JOB_ADD_HREF = `/jobs?new=1&name=${encodeURIComponent('Henderson kitchen')}&client=Sarah&location=${encodeURIComponent('12 Rata Street')}`;

const CLOSE_ON_TODAY = [
  '.day-dial__close',
  '.capture-act-backdrop .ins-nav-dismiss',
  '.sheet-backdrop .ins-nav-dismiss',
  '[data-instrument-depth-dialog] .ins-nav-dismiss',
];
const REVIEW_THEN_COMMIT = [
  { missing: '[data-walkthrough="capture-review"]', click: '[data-walkthrough="capture-commit"]' },
];

const STEP_SPECS: Record<string, Record<string, StepSpec>> = {
  'capture-anything': {
    open: {
      instruction: 'Tap the Capture bar at the bottom of the screen.',
      href: '/',
      targets: ['[data-walkthrough="capture"]', '[data-testid="surface-capture-primary"]'],
      actions: ['capture-open'],
      close: ['.capture-act-backdrop .ins-nav-dismiss'],
    },
    type: {
      instruction: "Type 'call Julian' into the box.",
      href: '/?capture=1',
      targets: ['[data-walkthrough="capture-input"]'],
      actions: ['text'],
      ensure: [{ missing: '[data-walkthrough="capture-input"]', click: '[data-walkthrough="capture"]' }],
    },
    review: {
      instruction: 'Check the review card, then tap Next.',
      href: CAPTURE_HREF,
      targets: ['[data-walkthrough="capture-review"]'],
      ensure: [
        { missing: '[data-walkthrough="capture-input"]', click: '[data-walkthrough="capture"]' },
        ...REVIEW_THEN_COMMIT,
      ],
    },
    add: {
      instruction: 'Tap Add selected to Today to save it.',
      href: CAPTURE_HREF,
      targets: ['[data-walkthrough="capture-commit"]'],
      actions: ['capture'],
      ensure: [
        { missing: '[data-walkthrough="capture-input"]', click: '[data-walkthrough="capture"]' },
        ...REVIEW_THEN_COMMIT,
      ],
    },
  },
  'shape-your-day': {
    start: {
      instruction: 'Tap the ring at the top to open the day dial.',
      href: '/',
      targets: ['[data-walkthrough="day-dial"]'],
      actions: ['dial-open'],
      close: CLOSE_ON_TODAY,
    },
    next: {
      instruction: 'Find the task marked NEXT.',
      href: '/',
      targets: ['[data-next-task="true"]', '[data-task-id]'],
      close: CLOSE_ON_TODAY,
    },
    work: {
      instruction: 'Tap a task row, then tap Start to time it.',
      href: '/',
      targets: ['[data-task-id]'],
      actions: ['task-start', 'task-done'],
      close: CLOSE_ON_TODAY,
    },
    rain: {
      instruction: 'Open a task row and tap Carry to another day.',
      href: '/',
      targets: ['[data-task-id]'],
      close: CLOSE_ON_TODAY,
    },
    close: {
      instruction: 'Tap Close the day to compare planned and actual.',
      href: '/',
      targets: ['[data-walkthrough="close-day"]'],
      close: ['.day-dial__close'],
      reveal: ['.today-more-btn'],
    },
  },
  'client-call-site-meeting': {
    add: {
      instruction: 'Check the call details, then tap Add call.',
      href: MEETING_ADD_HREF,
      targets: ['[data-walkthrough="meeting-add"]'],
      actions: ['meeting'],
    },
    open: {
      instruction: 'Tap a meeting in the list to open it.',
      href: '/meetings',
      targets: ['[data-walkthrough="meeting-row"]'],
    },
    log: {
      instruction: 'Choose who is speaking, type one line, then tap Save.',
      href: '/meetings',
      targets: ['[data-walkthrough="meeting-log-input"]'],
      reveal: ['[data-walkthrough="meeting-notes-open"]', '[data-walkthrough="meeting-log-open"]'],
      actions: ['text'],
      openEntity: 'meeting',
    },
    followups: {
      instruction: 'Open Follow-ups and add one action.',
      href: '/meetings',
      targets: ['[data-walkthrough="meeting-followups"]', '#commitment-tab-outcomes'],
      close: ['[data-instrument-depth-dialog] .ins-nav-dismiss'],
      openEntity: 'meeting',
    },
    hang: {
      instruction: 'Check the open actions on Meetings.',
      href: '/meetings',
      targets: ['.meeting-pulse', '.desk-meetings-overview__metrics'],
      close: ['[data-instrument-depth-dialog] .ins-nav-dismiss'],
    },
  },
  'call-to-job': {
    capture: {
      instruction: 'Review the call details, then tap Add selected to Today.',
      href: JOB_CAPTURE_HREF,
      targets: ['[data-walkthrough="capture-commit"]'],
      actions: ['capture'],
      ensure: [
        { missing: '[data-walkthrough="capture-input"]', click: '[data-walkthrough="capture"]' },
        ...REVIEW_THEN_COMMIT,
      ],
    },
    job: {
      instruction: 'Check the job name and client, then tap Create job.',
      href: JOB_ADD_HREF,
      targets: ['[data-walkthrough="job-create"]'],
      actions: ['job'],
    },
    tasks: {
      instruction: 'Open the job and tap Add task.',
      href: '/jobs',
      targets: ['[data-walkthrough="job-add-task"]'],
      openEntity: 'job',
    },
    quote: {
      instruction: 'Open Waiting on and add the quote you wait for.',
      href: '/waiting',
      targets: ['[data-walkthrough="wait-add"]'],
    },
    follow: {
      instruction: 'Open the job and add the next step.',
      href: '/jobs',
      targets: ['[data-walkthrough="job-add-task"]'],
      openEntity: 'job',
    },
  },
  'keep-calendar-honest': {
    open: {
      instruction: 'Tap Day, Week or Month to switch the view.',
      href: '/calendar',
      targets: ['.calendar-views'],
      actions: ['calendar-view'],
    },
    connect: {
      instruction: 'Connect the calendar you already use.',
      href: '/connections',
      targets: ['[data-walkthrough="calendar-connect"]'],
    },
    clash: {
      instruction: 'Tap a day in the rail to check its commitments and clashes.',
      href: '/calendar',
      targets: ['.calendar-day-rail'],
      actions: ['calendar-day'],
    },
    add: {
      instruction: 'Tap Add on a day to add a meeting.',
      href: '/calendar',
      targets: ['.calendar-day__add'],
      reveal: ['.calendar-views__button'],
    },
    reminders: {
      instruction: 'Open Notifications and turn on reminders.',
      href: '/preferences',
      targets: ['#prefs-alerts'],
    },
  },
  'offline-sync': {
    online: {
      instruction: 'Open Dokkit while you have signal.',
      href: '/',
      targets: ['[data-testid="today-instrument"]'],
    },
    work: {
      instruction: 'Add a task, or tick one off.',
      href: '/',
      targets: ['[data-task-id]', '[data-walkthrough="capture"]'],
      actions: ['task-done', 'task-start'],
      close: CLOSE_ON_TODAY,
    },
    keep: {
      instruction: 'Leave Dokkit open while you work.',
      href: '/',
      targets: ['[data-testid="today-instrument"]'],
    },
    sync: {
      instruction: 'Watch the status line when signal returns.',
      href: '/',
      targets: ['.offline-status-bar'],
    },
    retry: {
      instruction: 'Open the status line and tap Retry sync if a change needs another try.',
      href: '/',
      targets: ['.offline-status-retry'],
    },
  },
};

function routeOf(href: string): string {
  try {
    return new URL(href, 'https://app.dokkit.test').pathname || '/';
  } catch {
    return '/';
  }
}

/** Builds the ordered walkthrough steps for a tutorial from the live content. */
export function walkthroughSteps(slug: string): WalkthroughStep[] {
  const tutorial = getTutorial(slug);
  if (!tutorial) return [];
  const specs = STEP_SPECS[slug] ?? {};
  return tutorial.steps.map((step, index) => {
    const spec = specs[step.id];
    const href = spec?.href ?? step.tryIt.href;
    return {
      slug,
      stepId: step.id,
      title: step.title,
      index,
      total: tutorial.steps.length,
      route: routeOf(href),
      href,
      instruction: spec?.instruction ?? step.tryIt.hint,
      targets: spec?.targets ?? [],
      actions: spec?.actions ?? [],
      reveal: spec?.reveal ?? [],
      close: spec?.close ?? [],
      ensure: spec?.ensure ?? [],
      openEntity: spec?.openEntity,
    };
  });
}

export function getWalkthroughStep(slug: string, stepId: string): WalkthroughStep | undefined {
  return walkthroughSteps(slug).find((step) => step.stepId === stepId);
}

export function totalWalkthroughSteps(slug: string): number {
  return walkthroughSteps(slug).length;
}

/** True when every tutorial's steps have a guided definition. */
export function allTutorialsHaveWalkthroughs(): boolean {
  return tutorials.every((tutorial) =>
    tutorial.steps.every((step) => Boolean(STEP_SPECS[tutorial.slug]?.[step.id])),
  );
}

// ── Engine state ──────────────────────────────────────────────────────────

export type WalkthroughStatus = 'idle' | 'running' | 'paused' | 'done' | 'skipped';

export type WalkthroughState = {
  status: WalkthroughStatus;
  slug: string;
  stepIndex: number;
  /** Step ids completed in this walkthrough (including the one in the Nice beat). */
  completed: string[];
  /** True for the short "Nice" beat after a real action advanced the step. */
  beat: boolean;
};

export const IDLE_WALKTHROUGH: WalkthroughState = {
  status: 'idle',
  slug: '',
  stepIndex: 0,
  completed: [],
  beat: false,
};

export function firstIncompleteStepIndex(slug: string, completed: string[] = []): number {
  const steps = walkthroughSteps(slug);
  const done = new Set(completed);
  const index = steps.findIndex((step) => !done.has(step.stepId));
  return index === -1 ? 0 : index;
}

export function isWalkthroughComplete(slug: string, completed: string[] = []): boolean {
  const steps = walkthroughSteps(slug);
  const done = new Set(completed);
  return steps.length > 0 && steps.every((step) => done.has(step.stepId));
}

/**
 * Starts a walkthrough. With `startStepId` it starts at that step (Try it);
 * otherwise it resumes at the first step not completed in saved progress.
 */
export function beginWalkthrough(
  slug: string,
  options: { startStepId?: string | null; completed?: string[] } = {},
): WalkthroughState {
  const steps = walkthroughSteps(slug);
  if (steps.length === 0) return IDLE_WALKTHROUGH;
  const known = new Set(steps.map((step) => step.stepId));
  const prior = (options.completed ?? []).filter((id) => known.has(id));
  let index = firstIncompleteStepIndex(slug, prior);
  if (options.startStepId) {
    const found = steps.findIndex((step) => step.stepId === options.startStepId);
    if (found >= 0) index = found;
  }
  return { status: 'running', slug, stepIndex: index, completed: prior, beat: false };
}

export function currentWalkthroughStep(state: WalkthroughState): WalkthroughStep | undefined {
  const steps = walkthroughSteps(state.slug);
  return steps[state.stepIndex];
}

function completeCurrent(state: WalkthroughState): WalkthroughState {
  const step = currentWalkthroughStep(state);
  if (!step) return state;
  const completed = state.completed.includes(step.stepId)
    ? state.completed
    : [...state.completed, step.stepId];
  return { ...state, completed };
}

/** Manual Next: ticks the current step and moves to the next one. */
export function advanceWalkthrough(state: WalkthroughState): WalkthroughState {
  if (state.status !== 'running') return state;
  const steps = walkthroughSteps(state.slug);
  const next = completeCurrent({ ...state, beat: false });
  if (state.stepIndex >= steps.length - 1) {
    return {
      ...next,
      completed: steps.map((step) => step.stepId),
      status: 'done',
      beat: false,
    };
  }
  return { ...next, stepIndex: state.stepIndex + 1, beat: false };
}

/**
 * A real action happened. If it matches the current step's safe action, the
 * step completes and the overlay shows the "Nice" beat before moving on.
 */
export function actionWalkthrough(
  state: WalkthroughState,
  action: WalkthroughAction,
): WalkthroughState {
  if (state.status !== 'running' || state.beat) return state;
  const step = currentWalkthroughStep(state);
  if (!step || !step.actions.includes(action)) return state;
  return { ...completeCurrent(state), beat: true };
}

/** Ends the "Nice" beat and moves to the next step (or finishes). */
export function finishBeatWalkthrough(state: WalkthroughState): WalkthroughState {
  if (state.status !== 'running' || !state.beat) return state;
  const steps = walkthroughSteps(state.slug);
  if (state.stepIndex >= steps.length - 1) {
    return {
      ...state,
      completed: steps.map((step) => step.stepId),
      status: 'done',
      beat: false,
    };
  }
  return { ...state, stepIndex: state.stepIndex + 1, beat: false };
}

export function backWalkthrough(state: WalkthroughState): WalkthroughState {
  if (state.status !== 'running') return state;
  const stepIndex = Math.max(0, state.stepIndex - 1);
  return { ...state, stepIndex, beat: false };
}

export function skipWalkthrough(state: WalkthroughState): WalkthroughState {
  if (state.status === 'idle' || state.status === 'done') return state;
  return { ...state, status: 'skipped', beat: false };
}

/**
 * Drops a step whose target cannot be found without marking it complete.
 * The overlay moves to the next step, or closes cleanly after the last one.
 */
export function dropWalkthroughStep(state: WalkthroughState): WalkthroughState {
  if (state.status !== 'running') return state;
  const steps = walkthroughSteps(state.slug);
  if (state.stepIndex >= steps.length - 1) {
    return { ...state, status: 'skipped', beat: false };
  }
  return { ...state, stepIndex: state.stepIndex + 1, beat: false };
}

export function pauseWalkthrough(state: WalkthroughState): WalkthroughState {
  if (state.status !== 'running') return state;
  return { ...state, status: 'paused', beat: false };
}

export function resumeWalkthrough(state: WalkthroughState): WalkthroughState {
  if (state.status !== 'paused') return state;
  return { ...state, status: 'running' };
}

function pathMatchesRoute(pathname: string, route: string): boolean {
  const clean = pathname.split('?')[0].split('#')[0] || '/';
  if (route === '/') return clean === '/' || clean === '';
  return clean === route || clean.startsWith(`${route}/`);
}

/**
 * Keeps the walkthrough in step with the screen. Leaving the step's screen
 * pauses it; coming back resumes it where it was.
 */
export function syncWalkthroughPath(
  state: WalkthroughState,
  pathname: string,
): WalkthroughState {
  if (state.status !== 'running' && state.status !== 'paused') return state;
  const step = currentWalkthroughStep(state);
  if (!step) return pauseWalkthrough(state);
  const here = pathMatchesRoute(pathname, step.route);
  if (here && state.status === 'paused') return resumeWalkthrough(state);
  if (!here && state.status === 'running') return pauseWalkthrough(state);
  return state;
}

// ── Placement ─────────────────────────────────────────────────────────────

export type RectLike = { left: number; top: number; right: number; bottom: number; width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };

export function rectsOverlap(
  a: Pick<RectLike, 'left' | 'top' | 'right' | 'bottom'>,
  b: Pick<RectLike, 'left' | 'top' | 'right' | 'bottom'>,
): boolean {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

export type PopoverPlacement =
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'center'
  | 'dock-top'
  | 'dock-bottom';

/**
 * Places the popover in free space around the target and clamps it inside the
 * safe area. It tries below, above, right and left of the target in that order.
 * When no side fits (a large target in the middle of a small phone), it docks
 * as a compact bar at the edge with the most room and the caller scrolls the
 * target to the other half of the screen.
 */
export function computePopoverPosition({
  target,
  viewport,
  popover,
  gap = 12,
  margin = 8,
  safeArea = { top: 0, right: 0, bottom: 0, left: 0 },
}: {
  target: RectLike | null;
  viewport: { width: number; height: number };
  popover: { width: number; height: number };
  gap?: number;
  margin?: number;
  safeArea?: Insets;
}): { left: number; top: number; placement: PopoverPlacement } {
  const minX = margin + safeArea.left;
  const maxX = Math.max(minX, viewport.width - margin - safeArea.right);
  const minY = margin + safeArea.top;
  const maxY = Math.max(minY, viewport.height - margin - safeArea.bottom);
  const width = Math.min(popover.width, Math.max(0, maxX - minX));
  const height = Math.min(popover.height, Math.max(0, maxY - minY));

  const clampX = (x: number) => Math.min(Math.max(x, minX), Math.max(minX, maxX - width));
  const clampY = (y: number) => Math.min(Math.max(y, minY), Math.max(minY, maxY - height));

  if (!target) {
    return {
      left: clampX((viewport.width - width) / 2),
      top: clampY((viewport.height - height) / 2),
      placement: 'center',
    };
  }

  const alignedX = clampX(target.left + target.width / 2 - width / 2);
  const alignedY = clampY(target.top + target.height / 2 - height / 2);

  // Below, then above the target.
  const belowTop = target.bottom + gap;
  if (belowTop + height <= maxY) {
    return { left: alignedX, top: clampY(belowTop), placement: 'bottom' };
  }
  const aboveTop = target.top - gap - height;
  if (aboveTop >= minY) {
    return { left: alignedX, top: clampY(aboveTop), placement: 'top' };
  }

  // Wide screens: try the right, then the left.
  const rightLeft = target.right + gap;
  if (rightLeft + width <= maxX) {
    return { left: clampX(rightLeft), top: alignedY, placement: 'right' };
  }
  const leftLeft = target.left - gap - width;
  if (leftLeft >= minX) {
    return { left: clampX(leftLeft), top: alignedY, placement: 'left' };
  }

  // No side fits: dock as a compact bar at the edge with the most room.
  // A target taller than half the viewport (or touching an edge) always uses
  // the bottom bar, and the host scrolls its top into the upper half.
  const roomBelow = maxY - target.bottom;
  const roomAbove = target.top - minY;
  const largeTarget =
    target.height > (maxY - minY) * 0.55 || target.top <= minY + 4 || target.bottom >= maxY - 4;
  if (largeTarget || roomBelow >= roomAbove) {
    return { left: alignedX, top: clampY(maxY - height), placement: 'dock-bottom' };
  }
  return { left: alignedX, top: clampY(minY), placement: 'dock-top' };
}

// ── Events, query string and first-run offer storage ──────────────────────

export const WALKTHROUGH_ACTION_EVENT = 'dokkit:walkthrough-action';
export const WALKTHROUGH_OFFER_EVENT = 'dokkit:walkthrough-offer';
export const WALKTHROUGH_MISSING_EVENT = 'dokkit:walkthrough-missing';
export const WALKTHROUGH_OFFER_KEY = 'dokkit:walkthrough-offer-v1';
export const WALKTHROUGH_ACTIVE_KEY = 'dokkit:walkthrough-active-v1';

export function emitWalkthroughAction(kind: WalkthroughAction) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(WALKTHROUGH_ACTION_EVENT, { detail: { kind } }));
  } catch {
    // Older WebViews without the CustomEvent constructor: ignore.
  }
}

export function withWalkthroughParams(href: string, slug: string, stepId?: string): string {
  const hashIndex = href.indexOf('#');
  const base = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : '';
  const [path, query = ''] = base.split('?');
  const params = new URLSearchParams(query);
  params.set('walkthrough', slug);
  if (stepId) params.set('wstep', stepId);
  return `${path}?${params.toString()}${hash}`;
}

export function readWalkthroughParams(search: string): { slug: string; stepId: string | null } | null {
  const params = new URLSearchParams(search);
  const slug = params.get('walkthrough');
  if (!slug) return null;
  if (!getTutorial(slug)) return null;
  return { slug, stepId: params.get('wstep') };
}

export function queueWalkthroughOffer(store: Pick<Storage, 'getItem' | 'setItem'> | null = safeLocal()) {
  if (!store) return;
  try {
    if (store.getItem(WALKTHROUGH_OFFER_KEY)) return;
    store.setItem(WALKTHROUGH_OFFER_KEY, 'pending');
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && store === safeLocal()) {
      window.dispatchEvent(new CustomEvent(WALKTHROUGH_OFFER_EVENT));
    }
  } catch {
    // Storage can be unavailable; the offer is optional.
  }
}

export function readWalkthroughOffer(store: Pick<Storage, 'getItem'> | null = safeLocal()): string | null {
  if (!store) return null;
  try {
    return store.getItem(WALKTHROUGH_OFFER_KEY);
  } catch {
    return null;
  }
}

export function settleWalkthroughOffer(
  value: 'dismissed' | 'started',
  store: Pick<Storage, 'getItem' | 'setItem'> | null = safeLocal(),
) {
  if (!store) return;
  try {
    store.setItem(WALKTHROUGH_OFFER_KEY, value);
  } catch {
    // Ignore unavailable storage.
  }
}

export function readActiveWalkthrough(
  store: Pick<Storage, 'getItem'> | null = safeSession(),
): WalkthroughState | null {
  if (!store) return null;
  try {
    const raw = store.getItem(WALKTHROUGH_ACTIVE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<WalkthroughState>;
    if (!value || typeof value.slug !== 'string') return null;
    if (!getTutorial(value.slug)) return null;
    const steps = walkthroughSteps(value.slug);
    const stepIndex =
      typeof value.stepIndex === 'number' && value.stepIndex >= 0 && value.stepIndex < steps.length
        ? Math.floor(value.stepIndex)
        : 0;
    const status =
      value.status === 'running' || value.status === 'paused' || value.status === 'done' || value.status === 'skipped'
        ? value.status
        : 'paused';
    const completed = Array.isArray(value.completed)
      ? value.completed.filter((id): id is string => typeof id === 'string')
      : [];
    return { status, slug: value.slug, stepIndex, completed, beat: false };
  } catch {
    return null;
  }
}

export function saveActiveWalkthrough(
  state: WalkthroughState | null,
  store: Pick<Storage, 'setItem' | 'removeItem'> | null = safeSession(),
) {
  if (!store) return;
  try {
    if (!state || state.status === 'idle' || state.status === 'skipped') {
      store.removeItem(WALKTHROUGH_ACTIVE_KEY);
      return;
    }
    store.setItem(
      WALKTHROUGH_ACTIVE_KEY,
      JSON.stringify({ ...state, beat: false }),
    );
  } catch {
    // Ignore unavailable storage.
  }
}

function safeLocal(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function safeSession(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}
