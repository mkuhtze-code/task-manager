/**
 * Device draft store for capture text.
 *
 * A draft is local only. It is either kept on this device (`saved`) or it is
 * not (`failed`), and the read-back check makes a silent quota or private-mode
 * refusal visible instead of pretending the words are safe.
 */

const DRAFT_PREFIX = 'dokkit.capture-draft.v1:';

export type DraftState = 'saved' | 'failed';

function key(userId: string | null | undefined): string {
  return `${DRAFT_PREFIX}${userId || 'anon'}`;
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveCaptureDraft(userId: string | null | undefined, text: string): DraftState {
  const store = storage();
  if (!store) return 'failed';
  try {
    if (!text.trim()) {
      store.removeItem(key(userId));
      return 'saved';
    }
    store.setItem(key(userId), text);
    return store.getItem(key(userId)) === text ? 'saved' : 'failed';
  } catch {
    return 'failed';
  }
}

export function loadCaptureDraft(userId: string | null | undefined): string {
  const store = storage();
  if (!store) return '';
  try {
    return store.getItem(key(userId)) ?? '';
  } catch {
    return '';
  }
}

export function clearCaptureDraft(userId: string | null | undefined): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(key(userId));
  } catch {
    // A draft that cannot be removed is still only local text.
  }
}
