'use client';

import { useEffect, useRef } from 'react';

import { requestConfirm } from '@/lib/ui/confirm';

export type LeaveGuard = {
  isDirty: () => boolean;
  save: () => Promise<boolean>;
};

const guards = new Set<LeaveGuard>();

export const LEAVE_SAVE_PROMPT = 'Save before leaving? Choose OK to save and leave, or Cancel to stay on this page.';

export function registerLeaveGuard(guard: LeaveGuard): () => void {
  guards.add(guard);
  return () => { guards.delete(guard); };
}

export function hasUnsavedChanges(): boolean {
  for (const guard of guards) {
    if (guard.isDirty()) return true;
  }
  return false;
}

/** Clears every dirty guard. Returns false if any save fails. */
export async function saveAllUnsaved(): Promise<boolean> {
  let allSaved = true;
  for (const guard of Array.from(guards)) {
    if (!guard.isDirty()) continue;
    try {
      const saved = await guard.save();
      if (!saved) allSaved = false;
    } catch {
      allSaved = false;
    }
  }
  return allSaved;
}

/**
 * Called before moving to another screen. When a screen has a pending save or
 * a failed save it asks whether to save first. Cancel keeps the user here so
 * no typed value is lost.
 */
export async function confirmLeaveWithSave(): Promise<boolean> {
  if (!hasUnsavedChanges()) return true;
  if (typeof window === 'undefined') return false;
  const wantsSave = await requestConfirm({ title: 'Save before leaving?', message: LEAVE_SAVE_PROMPT, confirmLabel: 'Save and leave', cancelLabel: 'Stay on this page', danger: false });
  if (!wantsSave) return false;
  return saveAllUnsaved();
}

/** Test-only reset. */
export function resetLeaveGuardsForTests(): void {
  guards.clear();
}

/**
 * Registers a screen's unsaved state. Covers closing or reloading the tab via
 * beforeunload, and internal links via a capture-phase click handler. Bottom
 * nav buttons call confirmLeaveWithSave directly.
 */
export function useLeaveGuard({ dirty, save }: { dirty: boolean; save: () => Promise<boolean> }) {
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const unregister = registerLeaveGuard({
      isDirty: () => dirtyRef.current,
      save: () => saveRef.current(),
    });

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };

    const onClick = (event: MouseEvent) => {
      if (!dirtyRef.current) return;
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as Element | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmLeaveWithSave().then((ok) => {
        if (ok) window.location.assign(url.href);
      });
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      unregister();
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, []);
}
