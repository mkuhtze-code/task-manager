// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveEntitlements } from '@/lib/billing/entitlements';
import {
  DESKTOP_SIDEBAR_COLLAPSED_KEY,
  formatNavCount,
  readDesktopSidebarCollapsed,
  writeDesktopSidebarCollapsed,
} from '@/lib/desktopSidebar';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  authedGet: vi.fn(),
  teamsNav: { hasTeam: false, managedTeams: [] as Array<{ role: string }>, ready: true },
}));

function supabaseTable(table: string) {
  const rows =
    table === 'tasks'
      ? [{ id: 't1' }, { id: 't2' }, { id: 't3' }, { id: 't4' }]
      : [];
  const adminRow = table === 'admins' ? { user_id: 'user-1' } : null;
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.neq = () => Promise.resolve({ data: rows, error: null });
  chain.maybeSingle = () => Promise.resolve({ data: adminRow, error: null });
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data: rows, error: null }).then(resolve, reject);
  return chain;
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
  usePathname: () => '/jobs',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: 'user-1' } } },
      })),
      signOut: vi.fn(async () => ({})),
    },
    from: vi.fn((table: string) => supabaseTable(table)),
  },
}));
vi.mock('@/lib/authedFetch', () => ({
  authedGet: mocks.authedGet,
}));
vi.mock('@/hooks/useEntitlements', () => ({
  useEntitlements: () => ({
    entitlements: resolveEntitlements({ accountTier: 'premium', billingStatus: 'active' }),
    loading: false,
  }),
}));
vi.mock('@/components/teams/TeamNavProvider', () => ({
  useTeamsNav: () => mocks.teamsNav,
}));
vi.mock('@/components/GearMenu', () => ({
  default: () => <button type="button" aria-label="Settings and tools">Gear</button>,
}));
vi.mock('@/components/DesktopQuickSwitcher', () => ({
  default: () => <button type="button" aria-label="Jump to…">Jump</button>,
}));

import DesktopSidebar from '@/components/DesktopSidebar';

beforeEach(() => {
  window.localStorage.clear();
  mocks.authedGet.mockResolvedValue({ ok: true, data: { count: 3 } });
  mocks.teamsNav.hasTeam = false;
  mocks.teamsNav.managedTeams = [];
  mocks.teamsNav.ready = true;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('desktop sidebar', () => {
  it('removes the test Layout control and groups plan, more and account destinations', async () => {
    const view = render(<DesktopSidebar />);
    const sidebar = view.container.querySelector('.desk-sidebar') as HTMLElement;
    expect(sidebar).toBeTruthy();

    expect(within(sidebar).queryByText(/Layout/i)).toBeNull();
    expect(within(sidebar).queryByTitle(/Cycle layout/i)).toBeNull();

    const main = within(sidebar).getByRole('navigation', { name: 'Products' });
    expect(within(main).getByRole('link', { name: /Today/ })).toBeTruthy();
    expect(within(main).getByRole('link', { name: 'Jobs' })).toBeTruthy();
    expect(within(main).getByRole('link', { name: 'Meetings' })).toBeTruthy();
    expect(within(main).getByRole('link', { name: 'Travel' })).toBeTruthy();
    expect(within(main).queryByRole('link', { name: 'Teams' })).toBeNull();

    const more = within(sidebar).getByRole('navigation', { name: 'More' });
    const incoming = await within(more).findByRole('link', { name: /Incoming/ });
    await waitFor(() => expect(incoming.textContent).toContain('3'));
    expect(within(more).getByRole('link', { name: 'Analytics' })).toBeTruthy();
    expect(within(more).getByRole('link', { name: 'Connections' })).toBeTruthy();
    expect(within(more).getByRole('link', { name: 'Contact' })).toBeTruthy();

    const account = within(sidebar).getByRole('navigation', { name: 'Account and settings' });
    expect(within(account).getByRole('link', { name: 'Preferences' })).toBeTruthy();
    expect(within(account).getByRole('link', { name: 'Account' })).toBeTruthy();
    expect(within(account).getByRole('button', { name: 'Log out' })).toBeTruthy();
    await waitFor(() =>
      expect(within(account).getByRole('link', { name: 'Admin' })).toBeTruthy()
    );
    expect(within(sidebar).getByRole('button', { name: 'Settings and tools' })).toBeTruthy();
    expect(within(main).getByRole('link', { name: /Today/ }).textContent).toContain('4');
  });

  it('shows Teams for owners and admins only', () => {
    mocks.teamsNav.hasTeam = true;
    mocks.teamsNav.managedTeams = [{ role: 'owner' }];
    const view = render(<DesktopSidebar />);
    const main = within(view.container).getByRole('navigation', { name: 'Products' });
    expect(within(main).getByRole('link', { name: 'Teams' })).toBeTruthy();
    cleanup();

    mocks.teamsNav.managedTeams = [];
    const member = render(<DesktopSidebar />);
    const memberMain = within(member.container).getByRole('navigation', {
      name: 'Products',
    });
    expect(within(memberMain).queryByRole('link', { name: 'Teams' })).toBeNull();
  });

  it('collapses, expands and remembers the choice between visits', () => {
    const first = render(<DesktopSidebar />);
    const sidebar = first.container.querySelector('.desk-sidebar') as HTMLElement;
    expect(sidebar.getAttribute('data-collapsed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(sidebar.getAttribute('data-collapsed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeTruthy();
    expect(window.localStorage.getItem(DESKTOP_SIDEBAR_COLLAPSED_KEY)).toBe('1');
    expect(readDesktopSidebarCollapsed()).toBe(true);

    fireEvent(window, new Event('dokkit:toggle-sidebar'));
    expect(sidebar.getAttribute('data-collapsed')).toBe('false');
    expect(window.localStorage.getItem(DESKTOP_SIDEBAR_COLLAPSED_KEY)).toBe('0');

    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    first.unmount();

    const second = render(<DesktopSidebar />);
    const remembered = second.container.querySelector('.desk-sidebar') as HTMLElement;
    expect(remembered.getAttribute('data-collapsed')).toBe('true');
  });

  it('formats quiet counts without overflow', () => {
    expect(formatNavCount(0)).toBe('0');
    expect(formatNavCount(7)).toBe('7');
    expect(formatNavCount(140)).toBe('99+');
    writeDesktopSidebarCollapsed(true);
    expect(readDesktopSidebarCollapsed()).toBe(true);
    writeDesktopSidebarCollapsed(false);
    expect(readDesktopSidebarCollapsed()).toBe(false);
  });
});
