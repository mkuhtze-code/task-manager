// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  detectPushState: vi.fn(),
  enablePushNotifications: vi.fn(),
  disablePushNotifications: vi.fn(),
  describeEnableFailure: vi.fn(),
  isAndroidShell: vi.fn(() => false),
}));

vi.mock('@/lib/notifications/webPush', () => ({
  detectPushState: mocks.detectPushState,
  enablePushNotifications: mocks.enablePushNotifications,
  disablePushNotifications: mocks.disablePushNotifications,
  describeEnableFailure: mocks.describeEnableFailure,
  isAndroidShell: mocks.isAndroidShell,
  PUSH_ENABLED_KEY: 'dokkit-notifications-enabled',
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { access_token: 'tok' } },
      })),
    },
  },
}));

vi.mock('@/lib/authedFetch', () => ({
  apiUrl: (path: string) => path,
}));

vi.mock('@/lib/ui/motion', () => ({
  ShimmerText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

import NotificationActions from '@/components/NotificationActions';

beforeEach(() => {
  mocks.detectPushState.mockResolvedValue('off');
  mocks.enablePushNotifications.mockResolvedValue({ ok: true, channel: 'vapid' });
  mocks.disablePushNotifications.mockResolvedValue({ ok: true });
  mocks.describeEnableFailure.mockImplementation(
    (result: { reason: string }) =>
      result.reason === 'denied'
        ? 'Notifications are blocked for this site. In Chrome, tap the site controls next to the address bar, allow notifications, then try again.'
        : 'Notifications are not set up yet. Ask support to finish setup.'
  );
  mocks.isAndroidShell.mockReturnValue(false);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, sent: 1 }),
    }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('NotificationActions button states', () => {
  it('shows Enable notifications and Send test when push is off', async () => {
    render(<NotificationActions />);
    await waitFor(() => expect(mocks.detectPushState).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Enable notifications' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send test' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Turn off notifications' })).toBeNull();
  });

  it('switches to a clear on state with a turn-off control after permission is granted', async () => {
    render(<NotificationActions />);
    fireEvent.click(screen.getByRole('button', { name: 'Enable notifications' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Turn off notifications' })).toBeTruthy()
    );
    expect(screen.getByText('Notifications on')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send test' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Turn off notifications' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Enable notifications' })).toBeTruthy()
    );
    expect(mocks.disablePushNotifications).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Notifications on')).toBeNull();
  });

  it('starts in the on state when this device is already registered', async () => {
    mocks.detectPushState.mockResolvedValue('on');
    render(<NotificationActions />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Turn off notifications' })).toBeTruthy()
    );
    expect(screen.getByText('Notifications on')).toBeTruthy();
  });

  it('shows the real reason and next step when permission is denied', async () => {
    mocks.enablePushNotifications.mockResolvedValue({ ok: false, reason: 'denied' });
    render(<NotificationActions />);
    fireEvent.click(screen.getByRole('button', { name: 'Enable notifications' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Notifications are blocked for this site.');
    expect(alert.textContent).toContain('address bar');
    expect(screen.getByRole('button', { name: 'Enable notifications' })).toBeTruthy();
  });

  it('shows the server error text from Send test instead of a generic connection message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 503,
        json: async () => ({
          error: 'Push is not set up on the server. Missing Vercel environment variables: VAPID_SUBJECT.',
        }),
      }))
    );
    render(<NotificationActions />);
    fireEvent.click(screen.getByRole('button', { name: 'Send test' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'Push is not set up on the server. Missing Vercel environment variables: VAPID_SUBJECT.'
    );
  });

  it('keeps the connection message only for a real network failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );
    render(<NotificationActions />);
    fireEvent.click(screen.getByRole('button', { name: 'Send test' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Couldn’t send the test notification.');
    expect(alert.textContent).toContain('connection');
  });
});
