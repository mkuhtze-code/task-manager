import { afterEach, describe, expect, it } from 'vitest';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { handleRovingListKeys } from '@/lib/desktop/listKeyboard';

type FakeItem = {
  focus: () => void;
  getClientRects: () => unknown[];
  hidden?: boolean;
};

function makeList(count: number) {
  let focused: FakeItem | null = null;
  const items: FakeItem[] = Array.from({ length: count }, () => {
    const item: FakeItem = {
      focus: () => { focused = item; },
      getClientRects: () => (item.hidden ? [] : [{}]),
    };
    return item;
  });
  const container = {
    contains: (node: unknown) => items.includes(node as FakeItem),
    querySelectorAll: () => items,
  };
  const fakeDocument = {
    get activeElement() { return focused; },
  };
  const originalDocument = globalThis.document;
  Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true, writable: true });
  return {
    container,
    items,
    focused: () => focused,
    focus: (index: number) => { focused = items[index]; },
    restore: () => { globalThis.document = originalDocument; },
  };
}

function press(container: unknown, key: string) {
  let prevented = false;
  const event = {
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    currentTarget: container as HTMLElement,
    preventDefault: () => { prevented = true; },
  } as unknown as ReactKeyboardEvent<HTMLElement>;
  handleRovingListKeys(event);
  return prevented;
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

describe('handleRovingListKeys', () => {
  it('moves focus down and up between visible rows', () => {
    const list = makeList(3);
    restore = list.restore;
    list.focus(0);
    expect(press(list.container, 'ArrowDown')).toBe(true);
    expect(list.focused()).toBe(list.items[1]);
    expect(press(list.container, 'ArrowDown')).toBe(true);
    expect(list.focused()).toBe(list.items[2]);
    // At the last row, focus stays put but the key is still handled.
    expect(press(list.container, 'ArrowDown')).toBe(true);
    expect(list.focused()).toBe(list.items[2]);
    expect(press(list.container, 'ArrowUp')).toBe(true);
    expect(list.focused()).toBe(list.items[1]);
  });

  it('jumps to the first and last row with Home and End', () => {
    const list = makeList(3);
    restore = list.restore;
    list.focus(1);
    expect(press(list.container, 'End')).toBe(true);
    expect(list.focused()).toBe(list.items[2]);
    expect(press(list.container, 'Home')).toBe(true);
    expect(list.focused()).toBe(list.items[0]);
  });

  it('skips hidden rows', () => {
    const list = makeList(3);
    restore = list.restore;
    list.items[1].hidden = true;
    list.focus(0);
    expect(press(list.container, 'ArrowDown')).toBe(true);
    expect(list.focused()).toBe(list.items[2]);
  });

  it('leaves Enter to the native link or button and ignores other keys', () => {
    const list = makeList(2);
    restore = list.restore;
    list.focus(0);
    expect(press(list.container, 'Enter')).toBe(false);
    expect(press(list.container, 'Tab')).toBe(false);
    expect(list.focused()).toBe(list.items[0]);
  });

  it('does nothing when focus is outside the list', () => {
    const list = makeList(2);
    restore = list.restore;
    const outside = { focus: () => {} };
    Object.defineProperty(globalThis.document, 'activeElement', { value: outside, configurable: true });
    expect(press(list.container, 'ArrowDown')).toBe(false);
    expect(list.focused()).toBeNull();
  });
});
