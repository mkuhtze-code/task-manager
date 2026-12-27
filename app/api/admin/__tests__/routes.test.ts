import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { hasPermission, type AdminRole } from '@/lib/admin/permissions';
import { createFakeSupabase } from './fakeSupabase';

const state = vi.hoisted(() => ({
  actorId: 'owner-1',
  role: 'owner' as AdminRole,
  fake: null as any,
  rateAllowed: true,
}));

vi.mock('@/lib/admin/requireAdmin', () => ({
  requireAdmin: async (_req: Request, permission?: any) => {
    if (permission && !hasPermission(state.role, permission)) {
      return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
    return { ok: true, userId: state.actorId, email: 'owner@example.com', role: state.role };
  },
}));
vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: new Proxy({}, {
    get(_t, prop) {
      return (state.fake as any).supabase[prop];
    },
  }),
}));
vi.mock('@/lib/ratelimit', () => ({
  checkRateLimit: async () => ({ allowed: state.rateAllowed, remaining: state.rateAllowed ? 10 : 0 }),
}));
vi.mock('@/lib/logError', () => ({ logError: vi.fn() }));

import { GET as listUsers } from '@/app/api/admin/users/route';
import { GET as getUser, PATCH as patchUser, DELETE as deleteUser } from '@/app/api/admin/users/[userId]/route';
import { POST as setStatus } from '@/app/api/admin/users/[userId]/status/route';
import { POST as legacySetStatus } from '@/app/api/admin/account-status/route';
import { POST as signInLink } from '@/app/api/admin/users/[userId]/sign-in-link/route';
import { GET as exportUser } from '@/app/api/admin/users/[userId]/export/route';
import { GET as dataView } from '@/app/api/admin/users/[userId]/data/route';
import { GET as listTeams } from '@/app/api/admin/teams/route';
import { GET as getTeam } from '@/app/api/admin/teams/[teamId]/route';
import { POST as teamAction } from '@/app/api/admin/teams/[teamId]/actions/route';
import { GET as listPlans } from '@/app/api/admin/plans/route';
import { PUT as putPlan } from '@/app/api/admin/plans/[key]/route';
import { GET as listCredits } from '@/app/api/admin/credits/route';
import { POST as adjustCredits } from '@/app/api/admin/credits/[userId]/route';
import { GET as getSettings, PUT as putSettings } from '@/app/api/admin/system-settings/route';
import { GET as getFlags, PATCH as patchFlag } from '@/app/api/admin/feature-flags/route';
import { GET as getPricing, PATCH as patchPricing } from '@/app/api/admin/pricing/route';
import { GET as listAnnouncements, POST as createAnnouncement, PATCH as patchAnnouncement, DELETE as deleteAnnouncement } from '@/app/api/admin/announcements/route';
import { GET as auditLog } from '@/app/api/admin/audit-log/route';

const USER_A = '00000000-0000-4000-8000-00000000000a';
const USER_B = '00000000-0000-4000-8000-00000000000b';
const TEAM_1 = '11111111-1111-4111-8111-111111111111';

function seed() {
  return {
    __auth_users: [
      { id: USER_A, email: 'amy@example.com', created_at: '2026-03-01T00:00:00.000Z', last_sign_in_at: '2026-03-02T08:00:00.000Z' },
      { id: USER_B, email: 'ben@example.com', created_at: '2026-03-02T00:00:00.000Z', last_sign_in_at: null },
      { id: 'owner-1', email: 'owner@example.com', created_at: '2026-02-01T00:00:00.000Z', last_sign_in_at: null },
    ],
    account_status: [
      { user_id: USER_A, status: 'active' },
      { user_id: USER_B, status: 'terminated' },
    ],
    admins: [
      { user_id: 'owner-1', role: 'owner', created_at: '2026-02-01T00:00:00.000Z' },
      { user_id: USER_A, role: 'admin', created_at: '2026-03-01T00:00:00.000Z' },
    ],
    user_settings: [
      { user_id: USER_A, account_tier: 'premium', onboarded: true },
      { user_id: USER_B, account_tier: 'free', onboarded: false },
    ],
    teams: [{ id: TEAM_1, name: 'Alpha Team', owner_id: USER_A, created_at: '2026-03-01T00:00:00.000Z' }],
    team_members: [
      { team_id: TEAM_1, user_id: USER_A, role: 'admin', status: 'active', joined_at: '2026-03-01T00:00:00.000Z' },
      { team_id: TEAM_1, user_id: USER_B, role: 'member', status: 'invited', joined_at: '2026-03-01T00:00:00.000Z' },
    ],
    team_activity: [{ id: 'act-1', team_id: TEAM_1, actor_id: USER_A, target_user_id: USER_B, action: 'member_invited', role: 'member', created_at: '2026-03-01T00:00:00.000Z' }],
    tasks: [
      { id: 't1', user_id: USER_A, text: 'Quote the kitchen', status: 'done', created_at: '2026-03-02T08:00:00.000Z', completed_at: '2026-03-02T09:00:00.000Z', capture_request_id: 'c1' },
      { id: 't2', user_id: USER_A, text: 'Order skirting', status: 'pending', created_at: '2026-03-02T10:00:00.000Z', completed_at: null, capture_request_id: null },
    ],
    jobs: [{ id: 'j1', user_id: USER_A, name: 'Ashworth kitchen', created_at: '2026-03-01T00:00:00.000Z' }],
    meetings: [{ id: 'm1', user_id: USER_A, text: 'Site survey', status: 'scheduled', created_at: '2026-03-01T00:00:00.000Z' }],
    trips: [{ id: 'tr1', user_id: USER_A, name: 'Bristol week', created_at: '2026-03-01T00:00:00.000Z' }],
    calendar_connections: [{ id: 'cc1', user_id: USER_A, access_token: 'super-secret', refresh_token: 'also-secret', sync_status: 'ok' }],
    admin_credits: [{ user_id: USER_A, balance: 5, updated_at: '2026-03-01T00:00:00.000Z' }],
    admin_credit_ledger: [],
    admin_audit_events: [
      { id: 'e1', actor_id: 'owner-1', action: 'users.plan_change', target_type: 'user', target_id: USER_A, target_label: 'amy@example.com', before_value: { plan: 'free' }, after_value: { plan: 'premium' }, metadata: null, created_at: '2026-03-02T09:00:00.000Z' },
    ],
    admin_plans: [
      { key: 'free', name: 'Free', summary: 'Core', tier: 'free', active: true, sort_order: 1, limits: {} },
      { key: 'premium', name: 'Dokkit', summary: 'Pro', tier: 'premium', active: true, sort_order: 2, limits: { team_seats: 5 } },
    ],
    admin_plan_entitlements: [
      { plan_key: 'premium', feature: 'jobs', enabled: true, limit_value: null },
      { plan_key: 'premium', feature: 'team', enabled: true, limit_value: 5 },
    ],
    admin_feature_flags: [{ key: 'announcements_enabled', label: 'Announcements banner', description: 'Banner', enabled: true, updated_at: '2026-03-01T00:00:00.000Z' }],
    admin_announcements: [
      { id: 'a1', title: 'Hello', body: 'World', tone: 'info', active: true, starts_at: null, ends_at: null, created_at: '2026-03-01T00:00:00.000Z', updated_at: '2026-03-01T00:00:00.000Z' },
    ],
    admin_system_settings: [{ key: 'team_seats_per_team', value: { value: 5 }, description: 'Seats', updated_at: '2026-03-01T00:00:00.000Z' }],
    site_pricing: [
      { id: 1, pricing_live: false, monthly_price: 12, yearly_price: 99, trial_days: 14, currency: 'NZD', updated_at: '2026-03-01T00:00:00.000Z', updated_by: null },
    ],
  };
}

function reset(role: AdminRole = 'owner', actorId = 'owner-1') {
  state.role = role;
  state.actorId = actorId;
  state.rateAllowed = true;
  state.fake = createFakeSupabase(seed());
}

function req(url: string, method = 'GET', body?: unknown) {
  return new NextRequest(`https://dokkit.space/app${url}`, {
    method,
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });

function lastAudit(action: string) {
  const rows = state.fake.tables.admin_audit_events.filter((r: any) => r.action === action);
  return rows[rows.length - 1];
}

describe('admin users API', () => {
  beforeEach(() => reset());

  it('lists users with filters and paging', async () => {
    const res = await listUsers(req('/api/admin/users?team=' + TEAM_1 + '&sort=email&dir=asc'));
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.total).toBe(1);
    expect(payload.users.map((u: any) => u.email)).toEqual(['amy@example.com']);
    expect(payload.teamOptions).toEqual([{ id: TEAM_1, name: 'Alpha Team' }]);
  });

  it('returns a user detail with usage and credits', async () => {
    const res = await getUser(req(`/api/admin/users/${USER_A}`), ctx({ userId: USER_A }));
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.user.plan).toBe('premium');
    expect(payload.usage.tasks).toBe(2);
    expect(payload.credits.balance).toBe(5);
    expect(lastAudit('users.view').target_id).toBe(USER_A);
  });

  it('denies a role change by an admin and allows a plan change', async () => {
    reset('admin', USER_A);
    const denied = await patchUser(req(`/api/admin/users/${USER_B}`, 'PATCH', { role: 'support' }), ctx({ userId: USER_B }));
    expect(denied.status).toBe(403);
    const allowed = await patchUser(req(`/api/admin/users/${USER_B}`, 'PATCH', { plan: 'premium' }), ctx({ userId: USER_B }));
    expect(allowed.status).toBe(200);
    const audit = lastAudit('users.plan_change');
    expect(audit.before_value).toEqual({ plan: 'free' });
    expect(audit.after_value).toEqual({ plan: 'premium' });
  });

  it('blocks changing your own admin role', async () => {
    const res = await patchUser(req(`/api/admin/users/owner-1`, 'PATCH', { role: 'admin' }), ctx({ userId: 'owner-1' }));
    expect(res.status).toBe(400);
  });

  it('protects the last owner from demotion and deletion', async () => {
    const demote = await patchUser(req(`/api/admin/users/owner-1`, 'PATCH', { role: 'admin' }), ctx({ userId: 'owner-1' }));
    expect(demote.status).toBe(400);
    reset('admin', USER_A);
    const del = await deleteUser(req(`/api/admin/users/owner-1`, 'DELETE', { confirmEmail: 'owner@example.com' }), ctx({ userId: 'owner-1' }));
    expect(del.status).toBe(400);
    expect((await del.json()).error).toMatch(/last owner/i);
  });

  it('changes a role with before and after recorded', async () => {
    const res = await patchUser(req(`/api/admin/users/${USER_B}`, 'PATCH', { role: 'support' }), ctx({ userId: USER_B }));
    expect(res.status).toBe(200);
    expect(state.fake.tables.admins.find((a: any) => a.user_id === USER_B).role).toBe('support');
    const audit = lastAudit('users.role_change');
    expect(audit.before_value).toEqual({ role: 'user' });
    expect(audit.after_value).toEqual({ role: 'support' });
  });

  it('deletes a user only with the typed email', async () => {
    const wrong = await deleteUser(req(`/api/admin/users/${USER_B}`, 'DELETE', { confirmEmail: 'nope@example.com' }), ctx({ userId: USER_B }));
    expect(wrong.status).toBe(400);
    const ok = await deleteUser(req(`/api/admin/users/${USER_B}`, 'DELETE', { confirmEmail: 'ben@example.com' }), ctx({ userId: USER_B }));
    expect(ok.status).toBe(200);
    expect(state.fake.tables.__auth_users.some((u: any) => u.id === USER_B)).toBe(false);
    expect(lastAudit('users.delete').before_value.email).toBe('ben@example.com');
  });

  it('suspends another user, blocks self-suspend and denies support all writes', async () => {
    const self = await setStatus(req(`/api/admin/users/owner-1/status`, 'POST', { status: 'terminated' }), ctx({ userId: 'owner-1' }));
    expect(self.status).toBe(400);
    const ok = await setStatus(req(`/api/admin/users/${USER_A}/status`, 'POST', { status: 'terminated' }), ctx({ userId: USER_A }));
    expect(ok.status).toBe(200);
    expect(lastAudit('users.status_change').after_value).toEqual({ status: 'terminated' });

    reset('support', USER_A);
    const denied = await setStatus(req(`/api/admin/users/${USER_B}/status`, 'POST', { status: 'active' }), ctx({ userId: USER_B }));
    expect(denied.status).toBe(403);
    const legacyDenied = await legacySetStatus(req('/api/admin/account-status', 'POST', { userId: USER_B, status: 'active' }));
    expect(legacyDenied.status).toBe(403);
    const exported = await exportUser(req(`/api/admin/users/${USER_A}/export`), ctx({ userId: USER_A }));
    expect(exported.status).toBe(403);
    const detail = await getUser(req(`/api/admin/users/${USER_A}`), ctx({ userId: USER_A }));
    expect((await detail.json()).recentActivity).toEqual([]);
    const data = await dataView(req(`/api/admin/users/${USER_A}/data`), ctx({ userId: USER_A }));
    expect((await data.json()).recent.tasks).toEqual([]);
  });

  it('blocks an admin from suspending another admin through either status route', async () => {
    reset('admin', USER_A);
    state.fake.tables.account_status.push({ user_id: 'owner-1', status: 'active' });
    // USER_A is an admin, owner-1 is the owner: neither may be suspended by an admin.
    const viaScoped = await setStatus(req(`/api/admin/users/owner-1/status`, 'POST', { status: 'terminated' }), ctx({ userId: 'owner-1' }));
    expect(viaScoped.status).toBe(403);
    const viaLegacy = await legacySetStatus(req('/api/admin/account-status', 'POST', { userId: 'owner-1', status: 'terminated' }));
    expect(viaLegacy.status).toBe(403);
    const selfAdmin = await legacySetStatus(req('/api/admin/account-status', 'POST', { userId: 'owner-1', status: 'active' }));
    expect(selfAdmin.status).toBe(403);
  });

  it('allows the owner to use the legacy status route', async () => {
    const res = await legacySetStatus(req('/api/admin/account-status', 'POST', { userId: USER_A, status: 'terminated' }));
    expect(res.status).toBe(200);
    expect(lastAudit('users.status_change').after_value).toEqual({ status: 'terminated' });
  });

  it('creates a sign-in link for the owner only with typed email and no link in the audit log', async () => {
    const noConfirm = await signInLink(req(`/api/admin/users/${USER_A}/sign-in-link`, 'POST', {}), ctx({ userId: USER_A }));
    expect(noConfirm.status).toBe(400);
    const res = await signInLink(req(`/api/admin/users/${USER_A}/sign-in-link`, 'POST', { confirmEmail: 'amy@example.com' }), ctx({ userId: USER_A }));
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.link).toContain('token=once');
    const audit = lastAudit('users.signin_link');
    expect(JSON.stringify(audit)).not.toContain('token=once');

    reset('support', USER_A);
    const supportDenied = await signInLink(req(`/api/admin/users/owner-1/sign-in-link`, 'POST', { confirmEmail: 'owner@example.com' }), ctx({ userId: 'owner-1' }));
    expect(supportDenied.status).toBe(403);
    reset('admin', USER_A);
    const adminDenied = await signInLink(req(`/api/admin/users/owner-1/sign-in-link`, 'POST', { confirmEmail: 'owner@example.com' }), ctx({ userId: 'owner-1' }));
    expect(adminDenied.status).toBe(403);
  });

  it('exports redacted data for the owner and blocks admins', async () => {
    const res = await exportUser(req(`/api/admin/users/${USER_A}/export`), ctx({ userId: USER_A }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('amy@example.com');
    // Tokens never appear in the export payload.
    expect(text).not.toContain('super-secret');
    expect(text).not.toContain('refresh_token');
    const payload = JSON.parse(text);
    expect(payload.settings.account_tier).toBe('premium');

    reset('admin', USER_A);
    const denied = await exportUser(req(`/api/admin/users/${USER_A}/export`), ctx({ userId: USER_A }));
    expect(denied.status).toBe(403);
  });

  it('serves a read-only data view with counts and no write path', async () => {
    const res = await dataView(req(`/api/admin/users/${USER_A}/data`), ctx({ userId: USER_A }));
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.readOnly).toBe(true);
    expect(payload.counts.tasks).toBe(2);
    expect(payload.note).toMatch(/Read-only/i);
  });

  it('rate limits destructive actions', async () => {
    state.rateAllowed = false;
    const res = await deleteUser(req(`/api/admin/users/${USER_B}`, 'DELETE', { confirmEmail: 'ben@example.com' }), ctx({ userId: USER_B }));
    expect(res.status).toBe(429);
  });
});

describe('admin teams API', () => {
  beforeEach(() => reset());

  it('lists teams with owners, members and seats', async () => {
    const res = await listTeams(req('/api/admin/teams'));
    const payload = await res.json();
    expect(payload.teams[0]).toMatchObject({ name: 'Alpha Team', ownerEmail: 'amy@example.com', memberCount: 1, pendingInvites: 1, seatLimit: 5 });
  });

  it('shows team members, invites and activity', async () => {
    const res = await getTeam(req(`/api/admin/teams/${TEAM_1}`), ctx({ teamId: TEAM_1 }));
    const payload = await res.json();
    expect(payload.members[0].isOwner).toBe(true);
    expect(payload.activity[0].action).toBe('member_invited');
  });

  it('refuses to remove the owner and removes or cancels other members', async () => {
    const owner = await teamAction(req(`/api/admin/teams/${TEAM_1}/actions`, 'POST', { action: 'remove_member', userId: USER_A }), ctx({ teamId: TEAM_1 }));
    expect(owner.status).toBe(400);
    const cancel = await teamAction(req(`/api/admin/teams/${TEAM_1}/actions`, 'POST', { action: 'cancel_invite', userId: USER_B }), ctx({ teamId: TEAM_1 }));
    expect(cancel.status).toBe(200);
    expect(state.fake.tables.team_members.find((m: any) => m.user_id === USER_B).status).toBe('removed');
    expect(lastAudit('teams.invite_cancel').before_value).toEqual({ role: 'member', status: 'invited' });
  });
});

describe('plans and credits API', () => {
  beforeEach(() => reset());

  it('lists plans with the billing gate on', async () => {
    const res = await listPlans(req('/api/admin/plans'));
    const payload = await res.json();
    expect(payload.billingGate).toBe('on');
    expect(payload.plans.map((p: any) => p.key)).toEqual(['free', 'premium']);
  });

  it('reserves plan edits for owners and records before and after', async () => {
    reset('admin', USER_A);
    const denied = await putPlan(req('/api/admin/plans/free', 'PUT', { name: 'Free', summary: 'Core', active: true }), ctx({ key: 'free' }));
    expect(denied.status).toBe(403);

    reset('owner', 'owner-1');
    const ok = await putPlan(req('/api/admin/plans/free', 'PUT', { name: 'Free', summary: 'Core plan', active: true, entitlements: [{ feature: 'team', enabled: true, limitValue: 2 }] }), ctx({ key: 'free' }));
    expect(ok.status).toBe(200);
    const audit = lastAudit('plans.update');
    expect(audit.before_value.name).toBe('Free');
    expect(audit.after_value.summary).toBe('Core plan');
  });

  it('adjusts credits with a reason and rejects a negative balance', async () => {
    const bad = await adjustCredits(req(`/api/admin/credits/${USER_A}`, 'POST', { delta: -50, reason: 'Too much' }), ctx({ userId: USER_A }));
    expect(bad.status).toBe(400);
    const missingReason = await adjustCredits(req(`/api/admin/credits/${USER_A}`, 'POST', { delta: 5, reason: '' }), ctx({ userId: USER_A }));
    expect(missingReason.status).toBe(400);
    const ok = await adjustCredits(req(`/api/admin/credits/${USER_A}`, 'POST', { delta: 10, reason: 'Goodwill' }), ctx({ userId: USER_A }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).balance).toBe(15);
    expect(state.fake.tables.admin_credit_ledger).toHaveLength(1);
    expect(lastAudit('credits.adjust').after_value).toMatchObject({ balance: 15, delta: 10, reason: 'Goodwill' });

    const list = await listCredits(req('/api/admin/credits'));
    expect((await list.json()).balances[0].balance).toBe(15);
  });
});

describe('settings, flags and announcements API', () => {
  beforeEach(() => reset());

  it('lets only owners update system settings and records before and after', async () => {
    reset('admin', USER_A);
    const denied = await putSettings(req('/api/admin/system-settings', 'PUT', { key: 'team_seats_per_team', value: 8 }));
    expect(denied.status).toBe(403);

    reset('owner', 'owner-1');
    const bad = await putSettings(req('/api/admin/system-settings', 'PUT', { key: 'team_seats_per_team', value: 999 }));
    expect(bad.status).toBe(400);
    const ok = await putSettings(req('/api/admin/system-settings', 'PUT', { key: 'team_seats_per_team', value: 8 }));
    expect(ok.status).toBe(200);
    expect(lastAudit('settings.update').before_value).toEqual({ value: { value: 5 } });
    expect(lastAudit('settings.update').after_value).toEqual({ value: { value: 8 } });
    const get = await getSettings(req('/api/admin/system-settings'));
    expect((await get.json()).posture.planGatesFlag).toBe('NEXT_PUBLIC_PLAN_GATES_OPEN');
  });

  it('lets only owners toggle flags and audits the change', async () => {
    reset('admin', USER_A);
    const denied = await patchFlag(req('/api/admin/feature-flags', 'PATCH', { key: 'announcements_enabled', enabled: false }));
    expect(denied.status).toBe(403);

    reset('owner', 'owner-1');
    const ok = await patchFlag(req('/api/admin/feature-flags', 'PATCH', { key: 'announcements_enabled', enabled: false }));
    expect(ok.status).toBe(200);
    expect(lastAudit('flags.update')).toMatchObject({ before_value: { enabled: true }, after_value: { enabled: false } });
    const list = await getFlags(req('/api/admin/feature-flags'));
    expect((await list.json()).flags[0].enabled).toBe(false);
  });

  it('lets only owners view and change website pricing, with hidden default and audit trail', async () => {
    reset('admin', USER_A);
    const deniedGet = await getPricing(req('/api/admin/pricing'));
    expect(deniedGet.status).toBe(403);
    const deniedPatch = await patchPricing(req('/api/admin/pricing', 'PATCH', { pricingLive: true }));
    expect(deniedPatch.status).toBe(403);

    reset('owner', 'owner-1');
    const initial = await getPricing(req('/api/admin/pricing'));
    expect(initial.status).toBe(200);
    const initialPayload = await initial.json();
    expect(initialPayload.persisted).toBe(true);
    expect(initialPayload.pricing).toMatchObject({
      pricingLive: false,
      monthlyPrice: 12,
      yearlyPrice: 99,
      trialDays: 14,
      currency: 'NZD',
    });
    expect(initialPayload.stripeWarning).toMatch(/STRIPE_PRICE_MONTHLY/);

    const on = await patchPricing(req('/api/admin/pricing', 'PATCH', { pricingLive: true }));
    expect(on.status).toBe(200);
    expect((await on.json()).pricing.pricingLive).toBe(true);
    const toggleAudit = lastAudit('pricing.update');
    expect(toggleAudit.before_value).toMatchObject({ pricingLive: false });
    expect(toggleAudit.after_value).toMatchObject({ pricingLive: true });
    expect(state.fake.tables.site_pricing[0].pricing_live).toBe(true);
    expect(state.fake.tables.site_pricing[0].updated_by).toBe('owner-1');

    const prices = await patchPricing(req('/api/admin/pricing', 'PATCH', { monthlyPrice: 15.5, yearlyPrice: 120, trialDays: 7 }));
    expect(prices.status).toBe(200);
    expect((await prices.json()).pricing).toMatchObject({ monthlyPrice: 15.5, yearlyPrice: 120, trialDays: 7, pricingLive: true });

    const badMonthly = await patchPricing(req('/api/admin/pricing', 'PATCH', { monthlyPrice: 0 }));
    expect(badMonthly.status).toBe(400);
    const badYearly = await patchPricing(req('/api/admin/pricing', 'PATCH', { monthlyPrice: 50, yearlyPrice: 10 }));
    expect(badYearly.status).toBe(400);
    const badTrial = await patchPricing(req('/api/admin/pricing', 'PATCH', { trialDays: 1.5 }));
    expect(badTrial.status).toBe(400);
    const badFlag = await patchPricing(req('/api/admin/pricing', 'PATCH', { pricingLive: 'yes' }));
    expect(badFlag.status).toBe(400);
    const empty = await patchPricing(req('/api/admin/pricing', 'PATCH', {}));
    expect(empty.status).toBe(400);

    state.fake.tables.site_pricing = [];
    const missing = await getPricing(req('/api/admin/pricing'));
    const missingPayload = await missing.json();
    expect(missingPayload.pricing.pricingLive).toBe(false);
    expect(missingPayload.pricing.updatedAt).toBeNull();
  });

  it('validates and manages announcements', async () => {
    const bad = await createAnnouncement(req('/api/admin/announcements', 'POST', { title: '', body: '' }));
    expect(bad.status).toBe(400);
    const created = await createAnnouncement(req('/api/admin/announcements', 'POST', { title: 'Maintenance', body: 'Tonight at 10', tone: 'warning' }));
    expect(created.status).toBe(201);
    const id = (await created.json()).announcement.id;
    expect(lastAudit('announcements.create').target_label).toBe('Maintenance');

    const patched = await patchAnnouncement(req('/api/admin/announcements', 'PATCH', { id, active: false }));
    expect(patched.status).toBe(200);
    expect(lastAudit('announcements.update').before_value.active).toBe(true);

    const list = await listAnnouncements(req('/api/admin/announcements'));
    expect((await list.json()).announcements.length).toBeGreaterThanOrEqual(2);

    const removed = await deleteAnnouncement(req('/api/admin/announcements', 'DELETE', { id }));
    expect(removed.status).toBe(200);
    expect(lastAudit('announcements.delete').before_value.title).toBe('Maintenance');
  });
});

describe('audit log API', () => {
  beforeEach(() => reset());

  it('returns before and after values and filters by target type', async () => {
    const res = await auditLog(req('/api/admin/audit-log?filter=users&targetType=user'));
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.events[0]).toMatchObject({
      action: 'users.plan_change',
      targetLabel: 'amy@example.com',
      before: { plan: 'free' },
      after: { plan: 'premium' },
    });
  });
});
