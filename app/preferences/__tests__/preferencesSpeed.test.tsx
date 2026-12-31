// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearEntitlementsCache } from '@/lib/billing/entitlementsCache';

const mocks = vi.hoisted(() => ({
  authedGet: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/authedFetch', () => ({
  apiUrl: (path: string) => `/app${path}`,
  authedGet: mocks.authedGet,
  authedFetch: vi.fn(async () => ({})),
}));
vi.mock('@/lib/supabaseClient', () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.order = () => chain;
  chain.limit = () => chain;
  chain.upsert = () => chain;
  chain.single = () => Promise.resolve({ data: null, error: null });
  chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data: [], error: null }).then(resolve, reject);
  return {
    supabase: {
      auth: {
        getSession: vi.fn(async () => ({
          data: { session: { user: { id: 'user-1' }, access_token: 'token' } },
        })),
      },
      from: vi.fn(() => chain),
    },
  };
});
vi.mock('@/components/AppHeader', () => ({
  default: ({ title }: { title: string }) => <header>{title}</header>,
}));
vi.mock('@/components/NotificationActions', () => ({ default: () => null }));
vi.mock('@/components/LocationAutocomplete', () => ({ default: () => null }));
vi.mock('@/components/SavedPlacesPanel', () => ({ default: () => null }));
vi.mock('@/components/LearnedCapturePanel', () => ({ default: () => null }));
vi.mock('@/components/NextTaskRulesPanel', () => ({ default: () => null }));
vi.mock('@/components/SpeedPanel', () => ({
  default: () => <div data-testid="speed-panel">Speed panel</div>,
}));

import Preferences from '../page';

beforeEach(() => {
  clearEntitlementsCache();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  clearEntitlementsCache();
});

describe('Preferences Speed section', () => {
  it('shows the Speed section when the server says the user is owner', async () => {
    mocks.authedGet.mockResolvedValue({ ok: true, status: 200, data: { isOwner: true } });
    render(<Preferences />);

    expect(await screen.findByTestId('speed-panel')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Speed' }).getAttribute('href')).toBe('#prefs-speed');
  });

  it('keeps the Speed section hidden when the server says the user is not owner', async () => {
    mocks.authedGet.mockResolvedValue({ ok: true, status: 200, data: { isOwner: false } });
    render(<Preferences />);

    await waitFor(() => expect(mocks.authedGet).toHaveBeenCalledWith('/api/entitlements/owner'));
    expect(screen.queryByTestId('speed-panel')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Speed' })).toBeNull();
  });
});
