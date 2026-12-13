import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  markerRows: vi.fn(),
  insert: vi.fn(),
  insertResult: vi.fn(),
  deleted: vi.fn(),
  adminRows: vi.fn(),
  getUser: vi.fn(),
  sendEmail: vi.fn(),
  alert: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let op: 'select' | 'insert' | 'delete' = 'select';
      let head = false;
      const builder: any = {};
      for (const method of ['eq', 'gte', 'order', 'limit']) {
        builder[method] = () => builder;
      }
      builder.select = (_cols: string, options?: { head?: boolean }) => {
        head = Boolean(options?.head);
        return builder;
      };
      builder.insert = (row: unknown) => {
        op = 'insert';
        mocks.insert(row);
        return builder;
      };
      builder.delete = () => {
        op = 'delete';
        mocks.deleted();
        return builder;
      };
      builder.single = () => Promise.resolve(mocks.insertResult());
      builder.then = (resolve: (value: unknown) => unknown) => {
        if (op === 'delete') return Promise.resolve({ data: null, error: null }).then(resolve);
        if (op === 'insert') return Promise.resolve({ data: null, error: null }).then(resolve);
        if (table === 'admins') {
          return Promise.resolve({ data: mocks.adminRows(), error: null }).then(resolve);
        }
        if (head) return Promise.resolve({ count: mocks.count(), error: null }).then(resolve);
        return Promise.resolve(mocks.markerRows()).then(resolve);
      };
      return builder;
    },
    auth: { admin: { getUserById: (...args: unknown[]) => mocks.getUser(...args) } },
  },
}));

vi.mock('@/lib/email', () => ({
  contactInbox: () => 'support@dokkit.space',
  sendEmail: (...args: unknown[]) => mocks.sendEmail(...args),
  serverErrorAlertAdmin: (...args: unknown[]) => mocks.alert(...args),
}));

vi.mock('@/lib/billing/stripe', () => ({
  appBaseUrl: () => 'https://dokkit.space/app',
}));

import {
  ALERT_THRESHOLD,
  alertOnRepeatedFailures,
} from '@/lib/admin/errorAlerts';

const CONTENT = { subject: 'alert', html: '<p>html</p>', text: 'text' };

describe('alertOnRepeatedFailures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.count.mockReturnValue(ALERT_THRESHOLD);
    mocks.markerRows.mockReturnValue({ data: [], error: null });
    mocks.insertResult.mockReturnValue({ data: { id: 'marker-1' }, error: null });
    mocks.adminRows.mockReturnValue([{ user_id: 'admin-1' }]);
    mocks.getUser.mockResolvedValue({
      data: { user: { email: 'admin@dokkit.space' } },
    });
    mocks.alert.mockReturnValue(CONTENT);
    mocks.sendEmail.mockResolvedValue({ ok: true });
  });

  it('sends nothing under the threshold', async () => {
    mocks.count.mockReturnValue(ALERT_THRESHOLD - 1);

    await alertOnRepeatedFailures('teams:create');

    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('sends one alert when a route reaches the threshold', async () => {
    await alertOnRepeatedFailures('teams:create');

    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        route: 'system:alert-sent:teams:create',
        resolved: true,
      })
    );
    expect(mocks.alert).toHaveBeenCalledWith(
      expect.objectContaining({
        route: 'teams:create',
        count: ALERT_THRESHOLD,
        windowMinutes: 60,
        errorsUrl: 'https://dokkit.space/app/admin/errors',
      })
    );
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['admin@dokkit.space'],
        subject: 'alert',
      })
    );
  });

  it('sends no second alert in the same window', async () => {
    mocks.markerRows.mockReturnValue({ data: [{ id: 'marker-1' }], error: null });

    await alertOnRepeatedFailures('teams:create');

    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('ignores the email route, so a mail failure cannot loop', async () => {
    await alertOnRepeatedFailures('email:resend');

    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('falls back to the support inbox when no admin has an email', async () => {
    mocks.adminRows.mockReturnValue([]);

    await alertOnRepeatedFailures('teams:create');

    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: ['support@dokkit.space'] })
    );
  });

  it('removes the marker when the send fails', async () => {
    mocks.sendEmail.mockResolvedValue({ ok: false, error: 'no key' });

    await alertOnRepeatedFailures('teams:create');

    expect(mocks.deleted).toHaveBeenCalled();
  });
});
