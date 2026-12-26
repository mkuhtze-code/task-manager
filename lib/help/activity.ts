import type { HelpActivityKind } from './tutorials';

/**
 * Help activity bridge.
 *
 * A tutorial's Try it button stores a short-lived intent before opening the
 * real screen. When the real action is confirmed (capture saved, meeting
 * saved, job saved, Calendar or Today opened), the flow signals its activity
 * kind. If it matches the intent, one pending completion is saved locally so
 * the tutorial ticks that step when it opens again, even offline.
 *
 * This module never blocks or changes the real action. Errors are swallowed.
 */

export const TUTORIAL_INTENT_KEY = 'dokkit:tutorial-intent';
export const TUTORIAL_PENDING_KEY = 'dokkit:tutorial-pending';
export const HELP_ACTIVITY_EVENT = 'dokkit:help-activity';

export type TutorialIntent = {
  slug: string;
  stepId: string;
  kind: HelpActivityKind;
};

export type PendingCompletion = {
  slug: string;
  stepId: string;
  at: string;
};

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function sessionStore(): KeyValueStore | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function localStore(): KeyValueStore | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readJson<T>(store: KeyValueStore | null, key: string): T | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(store: KeyValueStore | null, key: string, value: unknown) {
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable; the step can still be ticked by hand.
  }
}

function remove(store: KeyValueStore | null, key: string) {
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

export function setTutorialIntent(intent: TutorialIntent, store: KeyValueStore | null = sessionStore()) {
  writeJson(store, TUTORIAL_INTENT_KEY, intent);
}

export function readTutorialIntent(store: KeyValueStore | null = sessionStore()): TutorialIntent | null {
  const value = readJson<TutorialIntent>(store, TUTORIAL_INTENT_KEY);
  if (
    !value ||
    typeof value.slug !== 'string' ||
    typeof value.stepId !== 'string' ||
    typeof value.kind !== 'string'
  ) {
    return null;
  }
  return value;
}

export function clearTutorialIntent(store: KeyValueStore | null = sessionStore()) {
  remove(store, TUTORIAL_INTENT_KEY);
}

export function readPendingCompletions(store: KeyValueStore | null = localStore()): PendingCompletion[] {
  const value = readJson<unknown>(store, TUTORIAL_PENDING_KEY);
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is PendingCompletion =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as PendingCompletion).slug === 'string' &&
      typeof (item as PendingCompletion).stepId === 'string',
  );
}

export function recordPendingCompletion(
  completion: PendingCompletion,
  store: KeyValueStore | null = localStore(),
) {
  const existing = readPendingCompletions(store);
  if (existing.some((item) => item.slug === completion.slug && item.stepId === completion.stepId)) {
    return;
  }
  writeJson(store, TUTORIAL_PENDING_KEY, [...existing, completion]);
}

export function takePendingCompletions(store: KeyValueStore | null = localStore()): PendingCompletion[] {
  const pending = readPendingCompletions(store);
  remove(store, TUTORIAL_PENDING_KEY);
  return pending;
}

/**
 * Called after a real action is confirmed. Records the pending completion only
 * when it matches the tutorial intent, then notifies any mounted cue.
 */
export function signalHelpActivity(
  kind: HelpActivityKind,
  options: {
    session?: KeyValueStore | null;
    local?: KeyValueStore | null;
    now?: () => Date;
  } = {},
): boolean {
  let recorded = false;
  try {
    const session = options.session === undefined ? sessionStore() : options.session;
    const local = options.local === undefined ? localStore() : options.local;
    const intent = readTutorialIntent(session);
    if (intent && intent.kind === kind) {
      const now = options.now ? options.now() : new Date();
      recordPendingCompletion({ slug: intent.slug, stepId: intent.stepId, at: now.toISOString() }, local);
      clearTutorialIntent(session);
      recorded = true;
    }
  } catch {
    // Never let tutorial bookkeeping affect the real action.
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(HELP_ACTIVITY_EVENT, { detail: { kind, recorded } }));
    } catch {
      // Older WebViews without CustomEvent constructor: ignore.
    }
  }
  return recorded;
}
