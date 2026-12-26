// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import ProPlanGate from '@/components/ProPlanGate';

afterEach(() => cleanup());

describe('ProPlanGate upgrade screen', () => {
  it('shows what is locked, the data promise, both prices and the subscribe path', () => {
    const view = render(<ProPlanGate feature="meetings" />);
    expect(screen.getByText(/Meetings is part of Dokkit/i)).toBeTruthy();
    expect(screen.getByText(/Your data is never deleted/i)).toBeTruthy();
    const text = (view.container.textContent || '').replace(/\s+/g, ' ');
    expect(text).toContain('$12 NZD / month');
    expect(text).toContain('14 day free trial');
    expect(text).toContain('$99 NZD / year');
    const cta = screen.getByRole('link', { name: 'See plans and subscribe' });
    expect(cta.getAttribute('href')).toBe('/account/billing?feature=meetings');
  });

  it('shows the calm ended state when lapsed', () => {
    render(<ProPlanGate feature="jobs" lapsed />);
    expect(screen.getByRole('heading', { name: 'Your Dokkit plan has ended' })).toBeTruthy();
    expect(screen.getByText(/Jobs is locked until you subscribe again/i)).toBeTruthy();
    expect(screen.getByText(/Your data is never deleted/i)).toBeTruthy();
  });
});
