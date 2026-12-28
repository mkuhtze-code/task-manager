import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => from(...args) },
}));

import {
  assertCanUseFeature,
  assertCanUseMeetings,
  loadEntitlementsForUser,
} from '../serverEntitlements';
import { PLAN_GATES_OPEN_FLAG } from '../planGates';
import type { ProFeature } from '../types';

const OWNER_USER_ID = 'owner-user-id';

const FEATURES: ProFeature[] = ['jobs', 'meetings', 'travel', 'calendar'];

function freeUserSettings() {
  const query: {
    select: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    maybeSingle: ReturnType<typeof vi.fn>;
  } = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { account_tier: 'free', billing_status: 'none' },
      error: null,
    }),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
  vi.stubEnv('DOKKIT_OWNER_USER_ID', OWNER_USER_ID);
  from.mockReturnValue(freeUserSettings());
});

afterEach(() => vi.unstubAllEnvs());

describe('server plan gate switch', () => {
  it('blocks a free account on every gated API capability by default', async () => {
    const ent = await loadEntitlementsForUser('free-user');
    expect(ent.tier).toBe('free');
    expect(ent.isPro).toBe(false);

    for (const [feature, label] of [
      ['jobs', 'Jobs'],
      ['meetings', 'Meetings'],
      ['travel', 'Travel'],
      ['calendar', 'Calendar'],
    ] as const) {
      await expect(assertCanUseFeature('free-user', feature), feature).resolves.toEqual({
        ok: false,
        status: 403,
        error: `${label} requires a Dokkit plan`,
      });
    }
    await expect(assertCanUseMeetings('free-user')).resolves.toMatchObject({
      ok: false,
      status: 403,
    });
  });

  it('lets a free account use every gated API capability when the switch is true', async () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'true');
    const ent = await loadEntitlementsForUser('free-user');
    expect(ent.tier).toBe('free');
    expect(ent.isPro).toBe(false);

    for (const feature of FEATURES) {
      await expect(assertCanUseFeature('free-user', feature), feature).resolves.toEqual({
        ok: true,
      });
    }
    await expect(assertCanUseMeetings('free-user')).resolves.toEqual({ ok: true });
  });

  it('lets the owner bypass the gate even when settings say free', async () => {
    const ent = await loadEntitlementsForUser(OWNER_USER_ID);
    expect(ent.isOwner).toBe(true);
    expect(ent.isPro).toBe(true);
    for (const feature of FEATURES) {
      await expect(assertCanUseFeature(OWNER_USER_ID, feature), feature).resolves.toEqual({
        ok: true,
      });
    }
  });
});
