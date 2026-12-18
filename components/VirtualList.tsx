'use client';

import { Fragment, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type VirtualListProps<T> = {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  getKey?: (item: T, index: number) => string | number;
  /** Lists below this length render normally (no extra DOM). */
  threshold?: number;
  /** Estimated row height in px, including the parent's row gap. */
  estimateSize?: number;
  overscan?: number;
};

type Window = { start: number; end: number };

function findScrollParent(node: HTMLElement): HTMLElement | null {
  let parent = node.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = window.getComputedStyle(parent);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && parent.scrollHeight > parent.clientHeight) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

/**
 * Dependency-free windowing for long desktop lists. Small lists render every
 * row directly, so existing DOM, screenshots and keyboard order stay the same.
 * Long lists keep a bounded number of rows in the DOM and use flow spacers so
 * the scroll container grows to the full estimated height.
 */
export default function VirtualList<T>({
  items,
  renderItem,
  getKey,
  threshold = 40,
  estimateSize = 52,
  overscan = 6,
}: VirtualListProps<T>) {
  const virtual = items.length >= threshold;
  const hostRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<Window>(() => ({ start: 0, end: Math.min(items.length, 14) }));

  const measure = useCallback(() => {
    if (!virtual) return;
    const host = hostRef.current;
    if (!host) return;
    const scroller = findScrollParent(host);
    const hostRect = host.getBoundingClientRect();
    let viewportTop: number;
    let viewportHeight: number;
    if (!scroller) {
      viewportTop = window.scrollY;
      viewportHeight = window.innerHeight;
    } else {
      const scrollerRect = scroller.getBoundingClientRect();
      viewportTop = scrollerRect.top;
      viewportHeight = scroller.clientHeight;
    }
    const relativeTop = hostRect.top - viewportTop;
    const visibleStart = Math.max(0, -relativeTop);
    const visibleEnd = visibleStart + Math.max(viewportHeight, 240);
    const start = Math.max(0, Math.floor(visibleStart / estimateSize) - overscan);
    const end = Math.min(items.length, Math.ceil(visibleEnd / estimateSize) + overscan);
    setRange((current) => (current.start === start && current.end === end ? current : { start, end }));
  }, [virtual, estimateSize, overscan, items.length]);

  useLayoutEffect(() => {
    if (!virtual) return;
    measure();
    const host = hostRef.current;
    if (!host) return;
    const scroller = findScrollParent(host);
    if (scroller) scroller.addEventListener('scroll', measure, { passive: true });
    else window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (resizeObserver) {
      resizeObserver.observe(host);
      if (scroller) resizeObserver.observe(scroller);
    }
    return () => {
      if (scroller) scroller.removeEventListener('scroll', measure);
      else window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      resizeObserver?.disconnect();
    };
  }, [virtual, measure]);

  if (!virtual) {
    return (
      <>
        {items.map((item, index) => (
          <Fragment key={getKey ? getKey(item, index) : index}>{renderItem(item, index)}</Fragment>
        ))}
      </>
    );
  }

  const rowSize = estimateSize;
  const start = Math.min(range.start, Math.max(0, items.length - 1));
  const end = Math.max(start, Math.min(range.end, items.length));
  const topHeight = start * rowSize;
  const bottomHeight = Math.max(0, (items.length - end) * rowSize);
  const visible: ReactNode[] = [];
  for (let index = start; index < end; index += 1) {
    visible.push(
      <Fragment key={getKey ? getKey(items[index], index) : index}>
        {renderItem(items[index], index)}
      </Fragment>
    );
  }

  return (
    <div
      ref={hostRef}
      data-virtual-list="true"
      data-virtual-total={items.length}
      data-virtual-start={start}
      data-virtual-end={end}
      style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 'none' }}
    >
      {topHeight > 0 ? <div aria-hidden="true" data-virtual-spacer="top" style={{ height: topHeight, flex: 'none' }} /> : null}
      {visible}
      {bottomHeight > 0 ? <div aria-hidden="true" data-virtual-spacer="bottom" style={{ height: bottomHeight, flex: 'none' }} /> : null}
    </div>
  );
}
