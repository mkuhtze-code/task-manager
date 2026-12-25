// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ui/confirm', () => ({ requestConfirm: confirmMock }));
import {
  confirmLeaveWithSave,
  hasUnsavedChanges,
  registerLeaveGuard,
  resetLeaveGuardsForTests,
  saveAllUnsaved,
  LEAVE_SAVE_PROMPT,
} from '@/lib/ui/leaveGuard';

function stubConfirm(value: boolean) {
  confirmMock.mockReset();
  confirmMock.mockResolvedValue(value);
  return confirmMock;
}

describe('leave guard', () => {
  afterEach(() => {
    resetLeaveGuardsForTests();
    vi.restoreAllMocks();
  });

  it('leaves immediately when nothing is dirty', async () => {
    const confirm = stubConfirm(false);
    expect(hasUnsavedChanges()).toBe(false);
    await expect(confirmLeaveWithSave()).resolves.toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('prompts before leaving with an unsaved change and saves when confirmed', async () => {
    const save = vi.fn().mockResolvedValue(true);
    registerLeaveGuard({ isDirty: () => true, save });
    const confirm = stubConfirm(true);
    expect(hasUnsavedChanges()).toBe(true);
    await expect(confirmLeaveWithSave()).resolves.toBe(true);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: LEAVE_SAVE_PROMPT }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('stays on the screen when the user cancels the prompt', async () => {
    const save = vi.fn().mockResolvedValue(true);
    registerLeaveGuard({ isDirty: () => true, save });
    stubConfirm(false);
    await expect(confirmLeaveWithSave()).resolves.toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('blocks leaving when a save fails so the value is not lost', async () => {
    registerLeaveGuard({ isDirty: () => true, save: vi.fn().mockResolvedValue(false) });
    stubConfirm(true);
    await expect(confirmLeaveWithSave()).resolves.toBe(false);
  });

  it('unregisters a guard when its screen unmounts', () => {
    const unregister = registerLeaveGuard({ isDirty: () => true, save: vi.fn().mockResolvedValue(true) });
    expect(hasUnsavedChanges()).toBe(true);
    unregister();
    expect(hasUnsavedChanges()).toBe(false);
  });

  it('saves only the dirty guards', async () => {
    const cleanSave = vi.fn().mockResolvedValue(true);
    const dirtySave = vi.fn().mockResolvedValue(true);
    registerLeaveGuard({ isDirty: () => false, save: cleanSave });
    registerLeaveGuard({ isDirty: () => true, save: dirtySave });
    await expect(saveAllUnsaved()).resolves.toBe(true);
    expect(cleanSave).not.toHaveBeenCalled();
    expect(dirtySave).toHaveBeenCalledTimes(1);
  });
});
