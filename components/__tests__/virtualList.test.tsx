// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import VirtualList from '@/components/VirtualList';

afterEach(() => cleanup());

describe('VirtualList', () => {
  it('renders every row for small lists without a wrapper', () => {
    const { container } = render(
      <VirtualList
        items={[1, 2, 3]}
        renderItem={(item) => <div key={item}>Row {item}</div>}
      />
    );
    expect(container.querySelector('[data-virtual-list]')).toBeNull();
    expect(container.textContent).toContain('Row 3');
  });

  it('bounds the DOM rows for long lists while keeping the full height', () => {
    const items = Array.from({ length: 120 }, (_, index) => index + 1);
    const { container } = render(
      <VirtualList
        items={items}
        getKey={(item) => item}
        renderItem={(item) => <div key={item}>Row {item}</div>}
      />
    );
    const host = container.querySelector('[data-virtual-list="true"]') as HTMLElement;
    expect(host).toBeTruthy();
    expect(host.dataset.virtualTotal).toBe('120');
    const renderedRows = host.querySelectorAll('div:not([data-virtual-spacer])');
    expect(renderedRows.length).toBeLessThan(120);
    expect(host.querySelector('[data-virtual-spacer="bottom"]')).toBeTruthy();
  });
});
