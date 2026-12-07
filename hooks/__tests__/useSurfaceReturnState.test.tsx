// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSurfaceReturnState } from '@/hooks/useSurfaceReturnState';

const KEY = 'dokkit.surface-return.test.v1';

beforeEach(() => {
  document.body.innerHTML = '';
  window.sessionStorage.clear();
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  vi.restoreAllMocks();
});

describe('useSurfaceReturnState', () => {
  it('restores saved view state and scroll after the surface is ready', async () => {
    window.sessionStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        state: {
          filter: 'past',
          search: 'invoice',
          selectedDate: '2026-10-12',
          openTaskId: 'task-42',
          expandedId: 'task-42',
        },
        scrollY: 320,
      }),
    );
    const restore = vi.fn();
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const { rerender } = renderHook(
      ({ ready }) =>
        useSurfaceReturnState(
          KEY,
          {
            filter: 'all',
            search: '',
            selectedDate: null,
            openTaskId: null,
            expandedId: null,
          },
          restore,
          ready,
        ),
      { initialProps: { ready: false } },
    );

    expect(restore).not.toHaveBeenCalled();
    rerender({ ready: true });

    await waitFor(() => {
      expect(restore).toHaveBeenCalledWith({
        filter: 'past',
        search: 'invoice',
        selectedDate: '2026-10-12',
        openTaskId: 'task-42',
        expandedId: 'task-42',
      });
      expect(scrollTo).toHaveBeenCalledWith(0, 320);
    });
  });

  it('saves the latest state and viewport when leaving a surface', async () => {
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 185,
    });
    const restore = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ state }) => useSurfaceReturnState(KEY, state, restore, true),
      {
        initialProps: {
          state: {
            filter: 'open',
            search: '',
            selectedDate: null,
            openTaskId: null,
            expandedId: null,
          },
        },
      },
    );

    rerender({
      state: {
        filter: 'done',
        search: 'client',
        selectedDate: '2026-10-15',
        openTaskId: 'task-42',
        expandedId: 'task-42',
      },
    });
    act(() => unmount());

    await waitFor(() => expect(JSON.parse(window.sessionStorage.getItem(KEY) || 'null')).toEqual({
      version: 1,
      state: {
        filter: 'done',
        search: 'client',
        selectedDate: '2026-10-15',
        openTaskId: 'task-42',
        expandedId: 'task-42',
      },
      scrollY: 185,
    }));
  });

  it('restores independent desktop navigator, main and inspector scroll positions', async () => {
    document.body.innerHTML = `
      <aside class="desk-workspace__navigator"><div class="desk-workspace__region-scroll"></div></aside>
      <section class="desk-workspace__main"><div class="desk-workspace__region-scroll"></div></section>
      <aside class="desk-workspace__inspector"><div class="desk-workspace__region-scroll"></div></aside>
    `;
    window.sessionStorage.setItem(KEY, JSON.stringify({
      version: 1,
      state: { filter: 'all' },
      scrollY: 0,
      scrollRegions: { navigator: 140, main: 520, inspector: 75 },
    }));

    const restore = vi.fn();
    renderHook(() => useSurfaceReturnState(KEY, { filter: 'open' }, restore, true));

    await waitFor(() => {
      const panes = document.querySelectorAll<HTMLElement>('.desk-workspace__region-scroll');
      expect(panes[0].scrollTop).toBe(140);
      expect(panes[1].scrollTop).toBe(520);
      expect(panes[2].scrollTop).toBe(75);
    });
  });

  it('saves only the workspace panes that exist on the current surface', async () => {
    document.body.innerHTML = `
      <aside class="desk-workspace__navigator"><div class="desk-workspace__region-scroll"></div></aside>
      <section class="desk-workspace__main"><div class="desk-workspace__region-scroll"></div></section>
    `;
    const panes = document.querySelectorAll<HTMLElement>('.desk-workspace__region-scroll');
    panes[0].scrollTop = 210;
    panes[1].scrollTop = 430;

    const { unmount } = renderHook(() =>
      useSurfaceReturnState(KEY, { filter: 'open' }, vi.fn(), true),
    );
    act(() => unmount());

    await waitFor(() => {
      expect(JSON.parse(window.sessionStorage.getItem(KEY) || 'null')).toMatchObject({
        scrollRegions: { navigator: 210, main: 430 },
      });
    });
  });

  it('ignores malformed or incompatible snapshots', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify({ version: 9, state: {}, scrollY: -1 }));
    const restore = vi.fn();

    renderHook(() => useSurfaceReturnState(KEY, { filter: 'all' }, restore, true));

    await waitFor(() => expect(restore).not.toHaveBeenCalled());
  });
});
