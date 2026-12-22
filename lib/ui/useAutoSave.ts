'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export const AUTO_SAVE_DELAY_MS = 600;

function defaultEquals<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Debounced save for one editable setting. The field keeps its value while a
 * save is pending or after it fails, and exposes flush() so a leave prompt can
 * save before navigation. Pass savedValue from the last successful load/save.
 */
export function useAutoSave<T>({
  value,
  savedValue,
  save,
  equals = defaultEquals,
  delay = AUTO_SAVE_DELAY_MS,
}: {
  value: T;
  savedValue: T;
  save: (value: T) => Promise<void>;
  equals?: (a: T, b: T) => boolean;
  delay?: number;
}) {
  const dirty = !equals(value, savedValue);
  const [status, setStatus] = useState<AutoSaveStatus>('idle');
  const [error, setError] = useState('');

  const valueRef = useRef(value);
  valueRef.current = value;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const saveRef = useRef(save);
  saveRef.current = save;
  const equalsRef = useRef(equals);
  equalsRef.current = equals;
  const savedValueRef = useRef(savedValue);
  savedValueRef.current = savedValue;
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const timerRef = useRef<number | null>(null);
  const lastSavedRef = useRef<T | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const runSave = useCallback(async (): Promise<boolean> => {
    clearTimer();
    const snapshot = valueRef.current;
    if (equalsRef.current(snapshot, savedValueRef.current)) {
      if (mountedRef.current) { setStatus('idle'); setError(''); }
      return true;
    }
    if (savingRef.current) return false;
    savingRef.current = true;
    if (mountedRef.current) { setStatus('saving'); setError(''); }
    try {
      await saveRef.current(snapshot);
      lastSavedRef.current = snapshot;
      savingRef.current = false;
      if (mountedRef.current) setStatus('saved');
      return true;
    } catch (cause) {
      savingRef.current = false;
      if (mountedRef.current) {
        setStatus('error');
        setError(cause instanceof Error && cause.message ? cause.message : 'Could not save. Your change is still here. Try again.');
      }
      return false;
    }
  }, [clearTimer]);

  const runSaveRef = useRef(runSave);
  runSaveRef.current = runSave;

  useEffect(() => {
    if (!dirty) {
      clearTimer();
      // Keep the quiet Saved confirmation after the parent updates the saved value.
      setStatus((current) => (current === 'saved' ? 'saved' : 'idle'));
      setError('');
      return;
    }
    // A failed save stays failed until the value changes or the user retries.
    setStatus((current) => (current === 'error' ? current : 'idle'));
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void runSaveRef.current();
    }, delay);
    return clearTimer;
  }, [value, savedValue, dirty, delay, clearTimer]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!dirtyRef.current) return true;
    return runSaveRef.current();
  }, []);

  return { status, error, dirty, flush: flush as () => Promise<boolean> };
}
