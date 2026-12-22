// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAutoSave } from '@/lib/ui/useAutoSave';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(initialSaved: string, saveImpl: (value: string) => Promise<void>) {
  let saved = initialSaved;
  const save = vi.fn(async (value: string) => {
    await saveImpl(value);
    saved = value;
  });
  const hook = renderHook(
    ({ value }: { value: string }) => useAutoSave({ value, savedValue: saved, save, delay: 500 }),
    { initialProps: { value: initialSaved } },
  );
  return {
    hook,
    save,
    setSaved: (next: string) => { saved = next; },
  };
}

describe('useAutoSave', () => {
  it('saves a text change after the short debounce and reports Saved', async () => {
    vi.useFakeTimers();
    const { hook, save } = setup('miles', async () => {});
    hook.rerender({ value: 'milesk' });
    expect(hook.result.current.dirty).toBe(true);
    expect(save).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(save).toHaveBeenCalledWith('milesk');
    expect(hook.result.current.status).toBe('saved');
    expect(hook.result.current.dirty).toBe(false);
  });

  it('does not save when the value matches the saved value', async () => {
    vi.useFakeTimers();
    const { hook, save } = setup('miles', async () => {});
    hook.rerender({ value: 'miles' });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(save).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe('idle');
  });

  it('keeps the dirty state and shows an inline error when a save fails', async () => {
    vi.useFakeTimers();
    const { hook } = setup('miles', async () => { throw new Error('Server is busy.'); });
    hook.rerender({ value: 'milesk' });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.error).toBe('Server is busy.');
    expect(hook.result.current.dirty).toBe(true);
  });

  it('flush saves a pending change before navigation', async () => {
    const { hook, save } = setup('miles', async () => {});
    hook.rerender({ value: 'milesk' });
    let ok = false;
    await act(async () => { ok = await hook.result.current.flush(); });
    expect(ok).toBe(true);
    expect(save).toHaveBeenCalledWith('milesk');
    expect(hook.result.current.status).toBe('saved');
  });

  it('flush returns false when the save fails', async () => {
    const { hook } = setup('miles', async () => { throw new Error('Server is busy.'); });
    hook.rerender({ value: 'milesk' });
    let ok = true;
    await act(async () => { ok = await hook.result.current.flush(); });
    expect(ok).toBe(false);
    expect(hook.result.current.status).toBe('error');
  });
});
