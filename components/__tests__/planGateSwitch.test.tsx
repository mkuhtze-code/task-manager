// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveEntitlements } from '@/lib/billing/entitlements';
import { PLAN_GATES_OPEN_FLAG } from '@/lib/billing/planGates';

const { push, replace } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => '/jobs',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/useEntitlements', () => ({
  useEntitlements: () => ({
    entitlements: resolveEntitlements({ accountTier: 'free', billingStatus: 'none' }),
    loading: false,
  }),
}));
vi.mock('@/components/teams/TeamNavProvider', () => ({
  useTeamsNav: () => ({ hasTeam: false }),
}));

import SurfaceNav from '@/components/SurfaceNav';
import DesktopProductNav from '@/components/DesktopProductNav';

afterEach(() => {
  cleanup();
  push.mockClear();
  replace.mockClear();
  vi.unstubAllEnvs();
});

describe('plan gate switch on navigation', () => {
  it('opens Pro tabs and desktop products for a free account by default', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    const view = render(
      <>
        <SurfaceNav active="today" />
        <DesktopProductNav />
      </>
    );

    expect(screen.getByRole('tab', { name: 'Jobs' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Meetings' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Travel' })).toBeTruthy();
    expect(view.container.querySelector('.locked')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Meetings' }));
    expect(push).toHaveBeenCalledWith('/meetings');

    const productNav = view.container.querySelector('.desk-product-nav');
    expect(productNav).toBeTruthy();
    expect(productNav!.querySelector('a[href="/jobs"]')).toBeTruthy();
    expect(productNav!.querySelector('a[href="/meetings"]')).toBeTruthy();
    expect(productNav!.querySelector('a[href="/travel"]')).toBeTruthy();
    expect(view.container.querySelector('.desk-product-tab-plan')).toBeNull();
  });

  it('locks Pro tabs back to billing and hides Pro products when the switch is false', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'false');
    const view = render(
      <>
        <SurfaceNav active="today" />
        <DesktopProductNav />
      </>
    );

    const jobsTab = screen.getByRole('tab', { name: 'Jobs (plan)' });
    expect(jobsTab.className).toContain('locked');
    fireEvent.click(jobsTab);
    expect(push).toHaveBeenCalledWith('/account/billing?feature=jobs');

    const productNav = view.container.querySelector('.desk-product-nav');
    expect(productNav).toBeTruthy();
    expect(productNav!.querySelector('a[href="/jobs"]')).toBeNull();
    expect(productNav!.querySelector('a[href="/meetings"]')).toBeNull();
    expect(productNav!.querySelector('a[href="/travel"]')).toBeNull();
    expect(view.container.querySelector('.desk-product-tab-plan')).toBeTruthy();
  });
});
