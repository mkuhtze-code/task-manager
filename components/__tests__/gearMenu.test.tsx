// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/app',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/supabaseClient', () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
  return {
    supabase: {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null } })),
        signOut: vi.fn(async () => ({})),
      },
      from: vi.fn(() => chain),
    },
  };
});

import GearMenu from '@/components/GearMenu';

afterEach(() => {
  cleanup();
});

describe('gear menu', () => {
  it('keeps Help and does not show Feedback', async () => {
    const view = render(<GearMenu userId="user-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings and tools' }));

    const menu = await waitFor(() => {
      const el = document.querySelector('.gear-dropdown') as HTMLElement | null;
      if (!el) throw new Error('menu not open');
      return el;
    });
    expect(within(menu).getByRole('menuitem', { name: 'Help' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Preferences' })).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', { name: 'Feedback' })).toBeNull();
    expect(within(view.container).queryByText('Feedback')).toBeNull();
  });
});
