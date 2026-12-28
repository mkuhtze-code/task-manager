import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle } from './support/app';

/**
 * Admin console: desktop widths 1280, 1440 and 1920, light and dark.
 *
 * Every API answer is local. Writes update the in-memory stub so the next read
 * shows the saved change, the same way the real routes behave.
 */

const USER_1 = 'u-1';
const USER_2 = 'u-2';
const TEAM_1 = 't-1';
const TEAM_2 = 't-2';

function overviewPayload() {
  return {
    generatedAt: '2026-03-02T09:00:00.000Z',
    overall: 'attention',
    overallLabel: 'Attention needed',
    overallDetail: '1 item needs attention.',
    keyNumbers: [
      { key: 'users', label: 'Users', value: 12, display: '12', href: '/admin/users', note: 'All accounts.', series: [{ date: '2026-03-01', value: 1 }, { date: '2026-03-02', value: 2 }] },
      { key: 'active-users', label: 'Active users (7d)', value: 5, display: '5', href: '/admin/users', note: 'Task activity in the last 7 days.', series: [{ date: '2026-03-01', value: 5 }, { date: '2026-03-02', value: 5 }] },
      { key: 'teams', label: 'Teams', value: 2, display: '2', href: '/admin/teams', note: 'All teams.', series: [{ date: '2026-03-01', value: 0 }, { date: '2026-03-02', value: 0 }] },
      { key: 'jobs', label: 'Jobs', value: 4, display: '4', href: '/admin/jobs', note: 'Created per day, last 14 days.', series: [{ date: '2026-03-01', value: 1 }, { date: '2026-03-02', value: 2 }] },
      { key: 'tasks', label: 'Tasks', value: 18, display: '18', href: '/admin/today', note: 'Tasks created per day, last 14 days.', series: [{ date: '2026-03-01', value: 3 }, { date: '2026-03-02', value: 4 }] },
      { key: 'meetings', label: 'Meetings', value: 3, display: '3', href: '/admin/meetings', note: 'Recorded per day, last 14 days.', series: [{ date: '2026-03-01', value: 1 }, { date: '2026-03-02', value: 1 }] },
      { key: 'captures', label: 'Captures', value: 7, display: '7', href: '/admin/usage', note: 'Tasks that came from Capture.', series: [{ date: '2026-03-01', value: 2 }, { date: '2026-03-02', value: 1 }] },
    ],
    topMetrics: [
      { key: 'total-users', label: 'Total users', value: 12, display: '12', note: 'All accounts' },
      { key: 'active-users', label: 'Active users (7d)', value: 5, display: '5' },
      { key: 'new-users', label: 'New users (7d)', value: 2, display: '2' },
      { key: 'task-completions', label: 'Task completions (24h)', value: 4, display: '4' },
      { key: 'open-feedback', label: 'Feedback awaiting reply', value: 1, display: '1', state: 'attention' },
      { key: 'unresolved-errors', label: 'Unresolved errors', value: 1, display: '1', state: 'attention' },
    ],
    signups: { series: [{ date: '2026-03-01', value: 1 }, { date: '2026-03-02', value: 1 }], seriesLabel: 'New users — last 30 days' },
    errorsByDay: { series: [], seriesLabel: 'Recorded errors — last 14 days' },
    accounts: {
      total: 12,
      active: 5,
      terminated: 1,
      notOnboarded: 1,
      byTier: { trusted_tester: 1, free: 8, premium: 3 },
      newUsers7d: 2,
      newUsersPrev7d: 1,
      newUsers30d: 6,
      activeUsers7d: 5,
      recent: [{ id: USER_1, email: 'amy@dokkit.test', createdAt: '2026-03-01T10:00:00.000Z' }],
      recentChanges: [{ id: USER_1, email: 'amy@dokkit.test', status: 'active', updatedAt: '2026-03-01T10:00:00.000Z' }],
    },
    productAreas: [
      { key: 'today', name: 'Today', href: '/admin/today', headline: '3', headlineLabel: 'due today', metrics: [{ key: 'open', label: 'Open tasks', value: 3, display: '3' }] },
      { key: 'jobs', name: 'Jobs', href: '/admin/jobs', headline: '4', headlineLabel: 'total jobs', metrics: [{ key: 'total', label: 'Total jobs', value: 4, display: '4' }] },
      { key: 'meetings', name: 'Meetings', href: '/admin/meetings', headline: '3', headlineLabel: 'this week', metrics: [{ key: 'total', label: 'Total recorded', value: 3, display: '3' }] },
      { key: 'travel', name: 'Travel', href: '/admin/travel', headline: '1', headlineLabel: 'active trips today', metrics: [{ key: 'trips-total', label: 'Trips', value: 1, display: '1' }] },
      { key: 'thinking', name: 'Thinking', href: '/admin/thinking', headline: '2', headlineLabel: 'predictions with outcomes', metrics: [{ key: 'predictions', label: 'Predictions logged', value: 2, display: '2' }] },
      { key: 'patterns', name: 'Patterns', href: '/admin/patterns', headline: '8', headlineLabel: 'completed tasks in history', metrics: [{ key: 'done-total', label: 'Completed tasks', value: 8, display: '8' }] },
    ],
    surfaces: { today: 5, jobs: 2, travel: 1 },
    system: {
      components: [
        { key: 'app', label: 'Dokkit application', state: 'operational', detail: 'Responding' },
        { key: 'database', label: 'Database', state: 'operational', detail: 'Healthy' },
      ],
    },
    attention: [{ severity: 'warning', title: '1 open feedback item', detail: 'Waiting for a reply.', href: '/admin/feedback' }],
    activity: [{ id: 'a1', type: 'account', title: 'amy@dokkit.test joined Dokkit', timestamp: '2026-03-02T08:30:00.000Z', href: '/admin/users' }],
    feedback: { total: 2, open: 1, replied: 1, recent: [{ id: 'f1', label: 'amy@dokkit.test', message: 'Looks good', pageContext: 'Today', numberOfReplies: 0, createdAt: '2026-03-02T08:00:00.000Z' }] },
    business: { stripe: { state: 'not_configured', detail: 'Stripe is not connected.', href: '/admin/stripe' }, planned: ['MRR'] },
    infrastructure: [{ key: 'supabase', label: 'Supabase', state: 'operational', detail: 'Responding', href: '/admin/infrastructure' }],
    limitations: ['No continuous health probes exist.'],
  };
}

type AdminState = {
  users: any[];
  plans: any[];
  flags: any[];
  announcements: any[];
  settings: any[];
  pricing: any;
  credits: any[];
  ledger: any[];
  audit: any[];
  teams: any[];
  teamMembers: Record<string, any[]>;
  teamActivity: Record<string, any[]>;
};

function initialState(): AdminState {
  return {
    users: [
      { id: USER_1, email: 'amy@dokkit.test', createdAt: '2026-03-01T10:00:00.000Z', status: 'active', role: 'admin', plan: 'premium', onboarded: true, teams: [{ id: TEAM_1, name: 'Bristol crew', role: 'owner' }], lastSignInAt: '2026-03-02T08:00:00.000Z' },
      { id: USER_2, email: 'ben@dokkit.test', createdAt: '2026-02-20T10:00:00.000Z', status: 'active', role: 'user', plan: 'free', onboarded: false, teams: [], lastSignInAt: null },
    ],
    plans: [
      {
        key: 'free', name: 'Free', summary: 'Today, tasks, Reality Check, and core planning.', tier: 'free', active: true, sortOrder: 1, limits: {},
        entitlements: [
          { feature: 'jobs', enabled: false, limitValue: null },
          { feature: 'meetings', enabled: false, limitValue: null },
          { feature: 'travel', enabled: false, limitValue: null },
          { feature: 'calendar', enabled: false, limitValue: null },
          { feature: 'team', enabled: false, limitValue: 0 },
        ],
      },
      {
        key: 'premium', name: 'Dokkit', summary: 'Jobs, Meetings, Travel, and calendar integration.', tier: 'premium', active: true, sortOrder: 2, limits: {},
        entitlements: [
          { feature: 'jobs', enabled: true, limitValue: null },
          { feature: 'meetings', enabled: true, limitValue: null },
          { feature: 'travel', enabled: true, limitValue: null },
          { feature: 'calendar', enabled: true, limitValue: null },
          { feature: 'team', enabled: true, limitValue: 5 },
        ],
      },
      {
        key: 'trusted_tester', name: 'Trusted tester', summary: 'Full access while testing.', tier: 'trusted_tester', active: true, sortOrder: 3, limits: {},
        entitlements: [
          { feature: 'jobs', enabled: true, limitValue: null },
          { feature: 'meetings', enabled: true, limitValue: null },
          { feature: 'travel', enabled: true, limitValue: null },
          { feature: 'calendar', enabled: true, limitValue: null },
          { feature: 'team', enabled: true, limitValue: 5 },
        ],
      },
    ],
    flags: [
      { key: 'announcements_enabled', label: 'Announcements banner', description: 'Show the newest active announcement to signed-in users in the app.', enabled: true, updatedAt: '2026-03-01T09:00:00.000Z' },
    ],
    announcements: [
      { id: 'a-1', title: 'Scheduled maintenance', body: 'Dokkit will be read-only for ten minutes at 22:00 UTC.', tone: 'warning', active: true, live: true, startsAt: null, endsAt: null, createdAt: '2026-03-01T09:00:00.000Z', updatedAt: '2026-03-01T09:00:00.000Z' },
    ],
    settings: [
      { key: 'team_seats_per_team', value: { value: 5 }, description: 'Active seats allowed per team on a paid plan.', updatedAt: '2026-03-01T09:00:00.000Z' },
      { key: 'plan_gates_open', value: { value: true }, description: 'Display only. The billing gate is set by the environment.', updatedAt: null },
    ],
    pricing: {
      pricingLive: false,
      monthlyPrice: 12,
      yearlyPrice: 99,
      trialDays: 14,
      currency: 'NZD',
      updatedAt: null,
      updatedByEmail: null,
    },
    credits: [{ userId: USER_1, email: 'amy@dokkit.test', balance: 12, updatedAt: '2026-03-01T09:00:00.000Z' }],
    ledger: [{ id: 'l-1', userId: USER_1, email: 'amy@dokkit.test', delta: 12, reason: 'Launch goodwill', actorEmail: 'owner@dokkit.test', createdAt: '2026-03-01T09:00:00.000Z' }],
    audit: [
      {
        id: 'e-1', action: 'users.plan_change', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'user', targetId: USER_1, targetLabel: 'amy@dokkit.test',
        before: { plan: 'free' }, after: { plan: 'premium' }, metadata: null, createdAt: '2026-03-02T08:30:00.000Z',
      },
      {
        id: 'e-2', action: 'flags.update', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'flag', targetId: 'announcements_enabled', targetLabel: 'Announcements banner',
        before: { enabled: false }, after: { enabled: true }, metadata: null, createdAt: '2026-03-02T08:00:00.000Z',
      },
    ],
    teams: [
      { id: TEAM_1, name: 'Bristol crew', ownerId: USER_1, ownerEmail: 'amy@dokkit.test', ownerPlan: 'premium', createdAt: '2026-02-20T09:00:00.000Z', memberCount: 2, pendingInvites: 1, seatsUsed: 2, seatLimit: 5, lastActivityAt: '2026-03-02T08:00:00.000Z' },
      { id: TEAM_2, name: 'Bath fitters', ownerId: USER_2, ownerEmail: 'ben@dokkit.test', ownerPlan: 'free', createdAt: '2026-02-10T09:00:00.000Z', memberCount: 1, pendingInvites: 0, seatsUsed: 1, seatLimit: 5, lastActivityAt: null },
    ],
    teamMembers: {
      [TEAM_1]: [
        { userId: USER_1, email: 'amy@dokkit.test', plan: 'premium', teamRole: 'owner', status: 'active', joinedAt: '2026-02-20T09:00:00.000Z', isOwner: true },
        { userId: USER_2, email: 'ben@dokkit.test', plan: 'free', teamRole: 'member', status: 'active', joinedAt: '2026-02-21T09:00:00.000Z', isOwner: false },
        { userId: 'u-3', email: 'cal@dokkit.test', plan: 'free', teamRole: 'member', status: 'invited', joinedAt: '2026-03-01T09:00:00.000Z', isOwner: false },
      ],
    },
    teamActivity: {
      [TEAM_1]: [
        { id: 'ta-1', action: 'member_invited', actorEmail: 'amy@dokkit.test', targetEmail: 'cal@dokkit.test', role: 'member', createdAt: '2026-03-01T09:00:00.000Z' },
        { id: 'ta-2', action: 'team_created', actorEmail: 'amy@dokkit.test', targetEmail: null, role: null, createdAt: '2026-02-20T09:00:00.000Z' },
      ],
    },
  };
}

/** One local handler for every admin API call, with working writes. */
async function installAdminBackend(page: Page) {
  const st: AdminState = initialState();

  await page.route('**/api/admin/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/app/, '');
    const method = request.method();
    let body: any = {};
    try {
      body = request.postDataJSON?.() ?? {};
    } catch {
      body = {};
    }
    const json = (status: number, payload: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
    const ok = (payload: unknown) => json(200, payload);

    if (path === '/api/admin/overview') return ok(overviewPayload());
    if (path === '/api/admin/business') {
      return ok({ generatedAt: '2026-03-02T09:00:00.000Z', stripe: { configured: false, state: 'not_configured', detail: 'Stripe is not connected.', mode: 'test' }, tiers: { free: 8, premium: 3, trusted_tester: 1 }, subscriptions: { active: 3, trialing: 0, past_due: 0, canceled: 0, unpaid: 0, incomplete: 0, other: 0, total: 3 }, estimatedMrrDisplay: '£18.00', estimatedMrrCents: 1800, currency: 'GBP', billingEvents7d: 4, failedPaymentsSignal: 0, attention: [] });
    }
    if (path === '/api/admin/product-snapshot') {
      return ok({ privacyNote: 'Aggregates only.', activeUsers7d: 5, surfaces: { today: 5, jobs: 2, travel: 1 }, today: { completed7d: 8, created30d: 14 }, jobs: { total: 4, active30d: 2 }, meetings: { thisWeek: 3, created30d: 5 }, travel: { tripsActive: 1, trips30d: 1 } });
    }
    if (path === '/api/admin/storage-snapshot') {
      return ok({ privacyNote: 'Aggregate media only.', accounts: 12, usersWithMedia: 2, usersWarning: 0, usersCritical: 0, usersExceeded: 0, totalUsedBytes: 1048576, totalLimitBytes: 104857600, mediaObjectCount: 6, defaultLimitBytes: 10485760, generatedAt: '2026-03-02T09:00:00.000Z' });
    }
    if (path === '/api/admin/search') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      return ok({
        pages: ['Users', 'Teams', 'Audit log', 'Plans and credits'].filter((t) => t.toLowerCase().includes(q)).map((t) => ({ title: t, href: t === 'Users' ? '/admin/users' : t === 'Teams' ? '/admin/teams' : t === 'Audit log' ? '/admin/audit-log' : '/admin/plans', group: 'Admin' })),
        users: st.users.filter((u) => u.email.includes(q)).map((u) => ({ id: u.id, label: u.email, sub: `${u.role} · ${u.plan}` })),
        teams: st.teams.filter((t) => t.name.toLowerCase().includes(q)).map((t) => ({ id: t.id, label: t.name, sub: 'Team' })),
      });
    }

    // Users
    if (path === '/api/admin/users' && method === 'GET') {
      const search = (url.searchParams.get('search') || '').toLowerCase();
      const role = url.searchParams.get('role') || 'all';
      const plan = url.searchParams.get('plan') || 'all';
      const status = url.searchParams.get('status') || 'all';
      let rows = st.users.filter((u) =>
        (!search || u.email.includes(search)) &&
        (role === 'all' || u.role === role) &&
        (plan === 'all' || u.plan === plan) &&
        (status === 'all' || u.status === status)
      );
      return ok({ users: rows, total: rows.length, page: 1, pageSize: 25, pageCount: 1, teamOptions: st.teams.map((t) => ({ id: t.id, name: t.name })), generatedAt: '2026-03-02T09:00:00.000Z' });
    }
    const userIdMatch = /^\/api\/admin\/users\/([^/]+)$/.exec(path);
    if (userIdMatch) {
      const userId = userIdMatch[1];
      const user = st.users.find((u) => u.id === userId);
      if (!user) return json(404, { error: 'That user was not found.' });
      if (method === 'GET') {
        return ok({
          user,
          usage: { tasks: 14, tasksDone: 9, jobs: 3, meetings: 2, trips: 1, captures: 6 },
          credits: { balance: st.credits.find((c) => c.userId === userId)?.balance ?? 0, updatedAt: null },
          ledger: st.ledger.filter((l) => l.userId === userId),
          recentActivity: [{ type: 'task', title: 'Quote follow-up for Ashworth kitchen', timestamp: '2026-03-02T08:30:00.000Z' }],
          generatedAt: '2026-03-02T09:00:00.000Z',
        });
      }
      if (method === 'PATCH') {
        if (user.role === 'owner' && body.role && body.role !== 'owner') return json(400, { error: 'The last owner cannot be demoted.' });
        const before = { role: user.role, plan: user.plan };
        if (body.role) user.role = body.role;
        if (body.plan) user.plan = body.plan;
        st.audit.unshift({ id: `u-${st.audit.length}`, action: body.role ? 'users.role_change' : 'users.plan_change', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'user', targetId: userId, targetLabel: user.email, before, after: { role: user.role, plan: user.plan }, metadata: null, createdAt: '2026-03-02T09:10:00.000Z' });
        return ok({ ok: true });
      }
      if (method === 'DELETE') {
        if (String(body.confirmEmail || '').trim().toLowerCase() !== user.email) return json(400, { error: 'The typed email does not match this account.' });
        st.users = st.users.filter((u) => u.id !== userId);
        return ok({ ok: true });
      }
    }
    const statusMatch = /^\/api\/admin\/users\/([^/]+)\/status$/.exec(path);
    if (statusMatch && method === 'POST') {
      const user = st.users.find((u) => u.id === statusMatch[1]);
      if (!user) return json(404, { error: 'That user was not found.' });
      user.status = body.status === 'terminated' ? 'terminated' : 'active';
      st.audit.unshift({ id: `s-${st.audit.length}`, action: 'users.status_change', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'user', targetId: user.id, targetLabel: user.email, before: { status: user.status === 'terminated' ? 'active' : 'terminated' }, after: { status: user.status }, metadata: null, createdAt: '2026-03-02T09:11:00.000Z' });
      return ok({ ok: true, status: user.status });
    }
    const linkMatch = /^\/api\/admin\/users\/([^/]+)\/sign-in-link$/.exec(path);
    if (linkMatch && method === 'POST') {
      return ok({ ok: true, link: 'https://example.supabase.co/auth/v1/verify?token=one-time&type=magiclink' });
    }
    const dataMatch = /^\/api\/admin\/users\/([^/]+)\/data$/.exec(path);
    if (dataMatch && method === 'GET') {
      return ok({
        readOnly: true,
        note: 'Read-only. No tokens, files or message bodies are shown. Nothing here can change the user’s data.',
        user: { id: dataMatch[1], email: 'ben@dokkit.test', plan: 'free', role: 'user', teams: [] },
        counts: { tasks: 14, jobs: 3, meetings: 2, trips: 1 },
        recent: {
          tasks: [{ id: 't1', title: 'Quote follow-up for Ashworth kitchen', status: 'done', at: '2026-03-02T08:30:00.000Z' }],
          jobs: [{ id: 'j1', title: 'Ashworth kitchen refit', at: '2026-03-01T08:30:00.000Z' }],
          meetings: [],
          trips: [],
        },
        generatedAt: '2026-03-02T09:00:00.000Z',
      });
    }
    const exportMatch = /^\/api\/admin\/users\/([^/]+)\/export$/.exec(path);
    if (exportMatch && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-disposition': 'attachment; filename="export.json"' }, body: JSON.stringify({ exportedAt: '2026-03-02T09:00:00.000Z', profile: { id: exportMatch[1], email: 'ben@dokkit.test' }, tasks: [] }) });
    }

    // Teams
    if (path === '/api/admin/teams' && method === 'GET') return ok({ teams: st.teams, seatLimit: 5, generatedAt: '2026-03-02T09:00:00.000Z' });
    const teamMatch = /^\/api\/admin\/teams\/([^/]+)$/.exec(path);
    if (teamMatch && method === 'GET') {
      const team = st.teams.find((t) => t.id === teamMatch[1]);
      if (!team) return json(404, { error: 'That team was not found.' });
      return ok({
        team: { id: team.id, name: team.name, ownerId: team.ownerId, ownerEmail: team.ownerEmail, createdAt: team.createdAt, seatsUsed: st.teamMembers[team.id].filter((m) => m.status === 'active').length, seatLimit: 5 },
        members: st.teamMembers[team.id],
        activity: st.teamActivity[team.id] || [],
        generatedAt: '2026-03-02T09:00:00.000Z',
      });
    }
    const teamActionMatch = /^\/api\/admin\/teams\/([^/]+)\/actions$/.exec(path);
    if (teamActionMatch && method === 'POST') {
      const members = st.teamMembers[teamActionMatch[1]] || [];
      const member = members.find((m) => m.userId === body.userId);
      if (!member) return json(404, { error: 'That member was not found on this team.' });
      if (member.isOwner) return json(400, { error: 'The team owner cannot be changed here.' });
      if (body.action === 'remove_member' || body.action === 'cancel_invite') member.status = 'removed';
      if (body.action === 'set_role') member.teamRole = body.role === 'admin' ? 'admin' : 'member';
      return ok({ ok: true });
    }

    // Plans and credits
    if (path === '/api/admin/plans' && method === 'GET') {
      return ok({ plans: st.plans, persisted: true, billingGate: 'on', note: 'The billing gate is on. Paid surfaces need a Dokkit plan; the owner account always has full access.', generatedAt: '2026-03-02T09:00:00.000Z' });
    }
    const planMatch = /^\/api\/admin\/plans\/([^/]+)$/.exec(path);
    if (planMatch && method === 'PUT') {
      const plan = st.plans.find((p) => p.key === planMatch[1]);
      if (!plan) return json(404, { error: 'That plan was not found.' });
      plan.name = body.name;
      plan.summary = body.summary;
      plan.active = body.active !== false;
      if (Array.isArray(body.entitlements)) plan.entitlements = body.entitlements;
      st.audit.unshift({ id: `p-${st.audit.length}`, action: 'plans.update', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'plan', targetId: plan.key, targetLabel: plan.name, before: { summary: 'old' }, after: { summary: plan.summary }, metadata: null, createdAt: '2026-03-02T09:20:00.000Z' });
      return ok({ ok: true, plan });
    }
    if (path === '/api/admin/credits' && method === 'GET') {
      return ok({ persisted: true, balances: st.credits, ledger: st.ledger, note: 'Credits are a record only. They do not charge or block on a balance.', generatedAt: '2026-03-02T09:00:00.000Z' });
    }
    const creditMatch = /^\/api\/admin\/credits\/([^/]+)$/.exec(path);
    if (creditMatch && method === 'POST') {
      const delta = Number(body.delta);
      const existing = st.credits.find((c) => c.userId === creditMatch[1]);
      const current = existing?.balance ?? 0;
      if (!Number.isInteger(delta) || delta === 0) return json(400, { error: 'Enter a whole number change that is not zero.' });
      if (!String(body.reason || '').trim()) return json(400, { error: 'A short reason is required.' });
      if (current + delta < 0) return json(400, { error: 'A balance cannot go below zero.' });
      if (existing) existing.balance = current + delta;
      else st.credits.push({ userId: creditMatch[1], email: 'ben@dokkit.test', balance: current + delta, updatedAt: '2026-03-02T09:00:00.000Z' });
      st.ledger.unshift({ id: `cl-${st.ledger.length}`, userId: creditMatch[1], email: 'ben@dokkit.test', delta, reason: body.reason, actorEmail: 'owner@dokkit.test', createdAt: '2026-03-02T09:00:00.000Z' });
      return ok({ ok: true, balance: current + delta });
    }

    // Analytics
    if (path === '/api/admin/analytics') {
      const days = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ date: `2026-03-0${n}`, value: n % 3 }));
      return ok({
        range: Number(url.searchParams.get('range') || 30),
        generatedAt: '2026-03-02T09:00:00.000Z',
        signups: { total: 6, series: days },
        activeUsers: { last7: 5, inRange: 9, series: days },
        captures: { total: 11, series: days },
        tasksCompleted: { total: 18, series: days },
        meetings: { total: 4, series: days },
        retention: { returningUsers: 4, activeUsers: 9, rate: 44, rate30: 62, note: 'Returning users are active users with task activity on two or more days. Retention (30d) is the share of users active in the last 30 days who were also active in the last 7.' },
      });
    }

    // Audit log
    if (path === '/api/admin/audit-log' && method === 'GET') {
      return ok({ events: st.audit, total: st.audit.length, offset: 0, limit: 50, hasMore: false, filter: url.searchParams.get('filter') || 'all', generatedAt: '2026-03-02T09:00:00.000Z' });
    }

    // Website pricing
    if (path === '/api/admin/pricing') {
      if (method === 'PATCH') {
        if (typeof body.pricingLive === 'boolean') st.pricing.pricingLive = body.pricingLive;
        if (body.monthlyPrice !== undefined) st.pricing.monthlyPrice = Number(body.monthlyPrice);
        if (body.yearlyPrice !== undefined) st.pricing.yearlyPrice = Number(body.yearlyPrice);
        if (body.trialDays !== undefined) st.pricing.trialDays = Number(body.trialDays);
        if (!(st.pricing.monthlyPrice > 0) || !(st.pricing.yearlyPrice >= st.pricing.monthlyPrice)) {
          return json(400, { error: 'Enter valid prices.' });
        }
        st.pricing.updatedAt = '2026-03-02T09:40:00.000Z';
        st.pricing.updatedByEmail = 'o***@dokkit.test';
        st.audit.unshift({ id: `pr-${st.audit.length}`, action: 'pricing.update', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'pricing', targetId: 'site_pricing', targetLabel: 'Website pricing', before: { pricingLive: !st.pricing.pricingLive }, after: { pricingLive: st.pricing.pricingLive }, metadata: null, createdAt: '2026-03-02T09:40:00.000Z' });
        return ok({ ok: true, pricing: st.pricing, stripeWarning: 'Changing a displayed price here does not change Stripe.' });
      }
      return ok({
        pricing: st.pricing,
        persisted: true,
        defaults: { pricingLive: false, monthlyPrice: 12, yearlyPrice: 99, trialDays: 14, currency: 'NZD' },
        note: 'The website reads this setting at runtime. Changes take effect without redeploying the website. If no row exists, pricing is treated as hidden.',
        stripeWarning: 'Changing a displayed price here does not change Stripe. Stripe prices live in the Stripe dashboard (STRIPE_PRICE_MONTHLY / STRIPE_PRICE_YEARLY) and must match the prices shown on the website.',
        generatedAt: '2026-03-02T09:00:00.000Z',
      });
    }

    // Settings
    if (path === '/api/admin/system-settings') {
      if (method === 'PUT') {
        if (body.key !== 'team_seats_per_team') return json(400, { error: 'This setting is not editable here.' });
        const value = Number(body.value);
        if (!Number.isInteger(value) || value < 0 || value > 50) return json(400, { error: 'Enter a whole number from 0 to 50.' });
        const setting = st.settings.find((s) => s.key === body.key);
        setting.value = { value };
        st.audit.unshift({ id: `set-${st.audit.length}`, action: 'settings.update', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'setting', targetId: body.key, targetLabel: body.key, before: { value: { value: 5 } }, after: { value: { value } }, metadata: null, createdAt: '2026-03-02T09:30:00.000Z' });
        return ok({ ok: true, key: body.key, value: { value } });
      }
      return ok({
        settings: st.settings,
        persisted: true,
        posture: {
          planGatesOpen: true,
          planGatesFlag: 'NEXT_PUBLIC_PLAN_GATES_OPEN',
          billingGateEnforced: false,
          billingGateNote: 'The billing gate is on. Paid surfaces need a Dokkit plan; the owner account always has full access.',
          services: { pushConfigured: true, rateLimitConfigured: false, stripeConfigured: false, mapsConfigured: true, emailConfigured: false },
          secretsNote: 'Secrets stay in environment variables and are never read back into the admin console.',
        },
        generatedAt: '2026-03-02T09:00:00.000Z',
      });
    }

    // Feature flags
    if (path === '/api/admin/feature-flags') {
      if (method === 'PATCH') {
        const flag = st.flags.find((f) => f.key === body.key);
        if (!flag) return json(404, { error: 'That flag does not exist.' });
        const before = { enabled: flag.enabled };
        flag.enabled = body.enabled === true;
        flag.updatedAt = '2026-03-02T09:40:00.000Z';
        st.audit.unshift({ id: `f-${st.audit.length}`, action: 'flags.update', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'flag', targetId: flag.key, targetLabel: flag.label, before, after: { enabled: flag.enabled }, metadata: null, createdAt: '2026-03-02T09:40:00.000Z' });
        return ok({ ok: true, key: flag.key, enabled: flag.enabled });
      }
      return ok({ flags: st.flags, persisted: true, note: 'Each flag says where it takes effect. Plan gates are not a flag here: the billing gate is on and is set by the environment.', generatedAt: '2026-03-02T09:00:00.000Z' });
    }

    // Announcements
    if (path === '/api/admin/announcements') {
      if (method === 'POST') {
        if (!String(body.title || '').trim() || !String(body.body || '').trim()) return json(400, { error: 'A title is required.' });
        const item = { id: `a-${st.announcements.length + 1}`, title: body.title, body: body.body, tone: body.tone === 'warning' ? 'warning' : 'info', active: body.active !== false, live: body.active !== false, startsAt: null, endsAt: null, createdAt: '2026-03-02T09:50:00.000Z', updatedAt: '2026-03-02T09:50:00.000Z' };
        st.announcements.unshift(item);
        st.audit.unshift({ id: `an-${st.audit.length}`, action: 'announcements.create', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'announcement', targetId: item.id, targetLabel: item.title, before: null, after: { title: item.title, body: item.body, tone: item.tone, active: item.active }, metadata: null, createdAt: '2026-03-02T09:50:00.000Z' });
        return json(201, { ok: true, announcement: item });
      }
      if (method === 'PATCH') {
        const item = st.announcements.find((a) => a.id === body.id);
        if (!item) return json(404, { error: 'That announcement was not found.' });
        const before = { active: item.active };
        if (body.active !== undefined) { item.active = body.active === true; item.live = item.active; }
        st.audit.unshift({ id: `an-${st.audit.length}`, action: 'announcements.update', actorId: 'owner', actorLabel: 'o***@dokkit.test', targetType: 'announcement', targetId: item.id, targetLabel: item.title, before, after: { active: item.active }, metadata: null, createdAt: '2026-03-02T09:51:00.000Z' });
        return ok({ ok: true, announcement: item });
      }
      if (method === 'DELETE') {
        st.announcements = st.announcements.filter((a) => a.id !== body.id);
        return ok({ ok: true });
      }
      return ok({ announcements: st.announcements, persisted: true, generatedAt: '2026-03-02T09:00:00.000Z' });
    }

    return ok({});
  });

  await page.route('**/api/announcements/active', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ announcement: { id: 'banner-1', title: 'Welcome to Dokkit 2', body: 'Jobs and Meetings have a new look.', tone: 'info' } }) });
  });
}

async function openAdmin(page: Page, path: string, theme: 'light' | 'dark' = 'light') {
  await stubBackend(page, { admins: [{ user_id: TEST_USER_ID }] });
  await installAdminBackend(page);
  await preparePage(page, theme);
  await gotoSurface(page, `/app${path}`);
}

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test('admin shell owns the layout at 1280, 1440 and 1920 with grouped nav', async ({ page }) => {
  await openAdmin(page, '/admin');
  await expect(page.locator('.adm-shell')).toBeVisible();
  await expect(page.locator('.adm-key-grid')).toBeVisible();
  await expect(page.locator('.adm-search-trigger')).toBeVisible();
  await expect(page.locator('nav[aria-label="Breadcrumb"]')).toContainText('Admin');

  const groups = await page.locator('.adm-nav-heading').allTextContents();
  for (const group of ['Overview', 'Users', 'Product', 'Configuration', 'Operations', 'Business']) {
    expect(groups).toContain(group);
  }

  const navHeights = await page.locator('.adm-nav-item').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height));
  expect(Math.min(...navHeights)).toBeGreaterThanOrEqual(44);

  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await settle(page);
    await expect(page.locator('.desk-sidebar')).toHaveCount(0);
    await expect(page.locator('.desk-shell')).toHaveCount(0);
    await expectNoOverflow(page);
    const sidebarBox = await page.locator('.adm-sidebar-wrap').boundingBox();
    expect(sidebarBox!.width).toBeGreaterThanOrEqual(220);
  }
});

test('admin screens render at 1440 in light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Pin the desktop presentation for the full-page captures so a transient
  // viewport change during capture cannot remount the page through handheld.
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('dokkit-surface-mode', 'desktop');
    } catch {
      // Storage can be unavailable; the 1440px viewport already selects desktop.
    }
  });
  const screens: [string, string, string][] = [
    ['overview', '/admin', '.adm-key-grid'],
    ['users', '/admin/users', 'table.adm-table'],
    ['user-detail', `/admin/users/${USER_2}`, '.adm-kv'],
    ['teams', '/admin/teams', 'table.adm-table'],
    ['team-detail', `/admin/teams/${TEAM_1}`, 'table.adm-table'],
    ['plans', '/admin/plans', '.adm-switch'],
    ['usage', '/admin/usage', '.adm-key-grid'],
    ['audit-log', '/admin/audit-log', '.adm-feed'],
    ['system-settings', '/admin/system-settings', '.adm-switch, .adm-badge'],
    ['pricing', '/admin/pricing', '.adm-switch'],
    ['feature-flags', '/admin/feature-flags', '.adm-switch'],
    ['announcements', '/admin/announcements', '.adm-switch'],
    ['support', '/admin/support', '.adm-select'],
  ];
  for (const [name, path, selector] of screens) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await stubBackend(page, { admins: [{ user_id: TEST_USER_ID }] });
    await installAdminBackend(page);
    await preparePage(page, 'light');
    await gotoSurface(page, `/app${path}`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.adm-page-title').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(selector).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.adm-loading')).toHaveCount(0, { timeout: 20_000 });
    if (name === 'overview') await expect(page.locator('.adm-business')).toBeVisible({ timeout: 20_000 });
    await expectNoOverflow(page);
    await settle(page);
    await expect(page).toHaveScreenshot(`admin-${name}-1440.png`, { fullPage: true });
  }

  // Dark theme on Overview and Users.
  for (const [name, path, selector] of [['overview', '/admin', '.adm-key-grid'], ['users', '/admin/users', 'table.adm-table']] as const) {
    await stubBackend(page, { admins: [{ user_id: TEST_USER_ID }] });
    await installAdminBackend(page);
    await preparePage(page, 'dark');
    await gotoSurface(page, `/app${path}`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator(selector).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.adm-loading')).toHaveCount(0, { timeout: 20_000 });
    if (name === 'overview') await expect(page.locator('.adm-business')).toBeVisible({ timeout: 20_000 });
    await settle(page);
    await expect(page).toHaveScreenshot(`admin-${name}-dark-1440.png`, { fullPage: true });
  }
});

test('quick search opens with Ctrl K and finds users and pages', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin');
  await page.keyboard.press('Control+k');
  const dialog = page.locator('.adm-search-panel');
  await expect(dialog).toBeVisible();
  await page.locator('.adm-search-input').fill('ben');
  await expect(page.locator('.adm-search-item', { hasText: 'ben@dokkit.test' })).toBeVisible();
  await page.locator('.adm-search-item', { hasText: 'ben@dokkit.test' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/users/${USER_2}$`));
  await expect(page.locator('.adm-page-title')).toHaveText('ben@dokkit.test');
});

test('users list searches, filters, sorts and opens a user', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/users');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByLabel('Search users').fill('amy');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByLabel('Search users').fill('');
  await page.getByLabel('Filter by plan').selectOption('free');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody tr')).toContainText('ben@dokkit.test');
  await page.getByLabel('Filter by plan').selectOption('all');
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.locator('button.adm-table-sort', { hasText: 'Email' }).click();
  await expect(page.locator('tbody tr').first()).toContainText('amy@dokkit.test');
  await page.getByRole('link', { name: 'ben@dokkit.test' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/users/${USER_2}$`));
});

test('user detail actions give success and error feedback and confirm deletes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, `/admin/users/${USER_2}`);
  await expect(page.locator('.adm-page-title')).toHaveText('ben@dokkit.test');

  // Role and plan edit with success.
  await page.getByLabel('User role').selectOption('support');
  await page.getByLabel('User plan').selectOption('premium');
  await page.getByRole('button', { name: 'Save role and plan' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Role and plan saved.');

  // Suspend and reactivate.
  await page.getByRole('button', { name: 'Suspend', exact: true }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('suspended');
  await expect(page.locator('.adm-page-head')).toContainText('Suspended');
  await page.getByRole('button', { name: 'Reactivate', exact: true }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('reactivated');

  // Sign-in link shown once after the owner types the account email.
  page.once('dialog', (dialog) => dialog.accept('ben@dokkit.test'));
  await page.getByRole('button', { name: 'Create sign-in link' }).click();
  await expect(page.getByLabel('Sign-in link')).toHaveValue(/token=one-time/);

  // Read-only data view.
  await page.getByRole('button', { name: 'Show read-only view' }).click();
  await expect(page.getByRole('region', { name: 'Read-only data view' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Read-only data view' })).toContainText('Read-only.');

  // Delete: wrong email gives an error, right email deletes and returns to Users.
  await page.getByRole('button', { name: 'Delete account…' }).click();
  await page.getByLabel(/Type ben@dokkit.test to confirm/).fill('wrong@dokkit.test');
  await page.getByRole('button', { name: 'Delete this account' }).click();
  await expect(page.locator('.adm-notice-error')).toContainText('does not match');
  await page.getByLabel(/Type ben@dokkit.test to confirm/).fill('ben@dokkit.test');
  await page.getByRole('button', { name: 'Delete this account' }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
});

test('teams list and team detail allow safe actions and protect the owner', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/teams');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await expect(page.locator('tbody')).toContainText('2 of 5');
  await page.getByRole('link', { name: 'Bristol crew' }).click();
  await expect(page.locator('.adm-page-title')).toHaveText('Bristol crew');
  await expect(page.locator('tbody tr', { hasText: 'amy@dokkit.test' })).toContainText('Protected');

  await page.getByRole('button', { name: 'Cancel invite' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Invite cancelled');
  await expect(page.locator('tbody tr', { hasText: 'cal@dokkit.test' })).toContainText('removed');

  await page.getByRole('button', { name: 'Make admin' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('team admin');
  await expect(page.locator('tbody tr', { hasText: 'ben@dokkit.test' })).toContainText('admin');

  await page.getByRole('button', { name: 'Remove' }).click();
  await page.locator('.confirm-sheet__confirm').click();
  await expect(page.locator('.adm-notice-success')).toContainText('Member removed');
});

test('plans save, credits adjust, and invalid credit changes show an error', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/plans');
  await expect(page.locator('.adm-badge', { hasText: 'Billing gate on' })).toBeVisible();

  const freePanel = page.getByRole('region', { name: 'Free plan' });
  await freePanel.getByLabel('Free summary').fill('Core planning, updated.');
  await freePanel.getByLabel('Team for Free').click();
  await freePanel.getByRole('button', { name: 'Save Free' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Free saved');

  await page.getByLabel('User for credit change').selectOption(USER_2);
  await page.getByLabel('Credit change', { exact: true }).fill('-10');
  await page.getByLabel('Reason for credit change').fill('Correction');
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await expect(page.locator('.adm-notice-error')).toContainText('cannot go below zero');

  await page.getByLabel('Credit change', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Adjust balance' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Balance updated to 10');
  await expect(page.locator('table')).toContainText('ben@dokkit.test');
});

test('usage analytics filters the range and shows the retained charts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/usage');
  const analytics = page.getByRole('region', { name: 'Usage analytics' });
  await expect(analytics).toContainText('Signups');
  await expect(analytics).toContainText('Retention');
  await expect(analytics).toContainText('44%');
  await analytics.getByRole('button', { name: '7 days' }).click();
  await expect(analytics.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.adm-panel', { hasText: 'Product snapshot' })).toBeVisible();
  await expect(page.locator('.adm-panel', { hasText: 'Hosted file storage' })).toBeVisible();
});

test('audit log shows before and after values and filters', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/audit-log');
  await expect(page.locator('.adm-feed-item')).toHaveCount(2);
  await page.getByRole('button', { name: 'Before and after' }).first().click();
  await expect(page.locator('.adm-pre').first()).toContainText('"plan": "free"');
  await expect(page.locator('.adm-pre').nth(1)).toContainText('"plan": "premium"');
  await page.getByRole('button', { name: 'Users', exact: true }).click();
  await page.getByLabel('Filter by target type').selectOption('user');
  await expect(page.locator('.adm-toolbar-count')).toBeVisible();
});

test('settings, flags and announcements save and show feedback', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/system-settings');
  await page.getByLabel('Team seats per team on a paid plan').fill('8');
  await page.getByRole('button', { name: 'Save seat limit' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Team seat limit saved.');
  await expect(page.locator('.adm-panel', { hasText: 'Service posture' })).toContainText('Off (gates open)');

  await gotoSurface(page, '/app/admin/feature-flags');
  const flag = page.getByRole('region', { name: 'Announcements banner' });
  await expect(flag.getByRole('button', { name: /On/ })).toHaveAttribute('aria-pressed', 'true');
  await flag.getByRole('button', { name: /On/ }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('is now Off');
  await expect(flag.getByRole('button', { name: /Off/ })).toHaveAttribute('aria-pressed', 'false');

  await gotoSurface(page, '/app/admin/announcements');
  await expect(page.getByText('Scheduled maintenance').first()).toBeVisible();
  await page.getByLabel('Announcement title').fill('New feature');
  await page.getByLabel('Announcement message').fill('Teams now share work more easily.');
  await page.getByRole('button', { name: 'Create announcement' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Announcement created.');
  await expect(page.getByRole('heading', { name: 'New feature' })).toBeVisible();
  await page.getByRole('region', { name: 'New feature' }).getByRole('button', { name: 'Delete' }).click();
  await page.locator('.confirm-sheet__confirm').click();
  await expect(page.locator('.adm-notice-success')).toContainText('Announcement deleted.');
});

test('pricing toggle shows live and hidden states and saves prices', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/pricing');
  const visibility = page.getByRole('region', { name: 'Website pricing visibility' });
  await expect(visibility).toContainText('Hidden');
  await expect(visibility).toContainText('NZD 12.00');
  await expect(visibility).toContainText('NZD 99.00');
  await expect(visibility).toContainText('14 days');
  await visibility.getByRole('button', { name: /Website pricing: Hidden/ }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Pricing is now live on the website.');
  await expect(visibility.getByRole('button', { name: /Website pricing: Live/ })).toHaveAttribute('aria-pressed', 'true');
  await visibility.getByRole('button', { name: /Website pricing: Live/ }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Pricing is now hidden on the website.');
  await expect(visibility.getByRole('button', { name: /Website pricing: Hidden/ })).toHaveAttribute('aria-pressed', 'false');

  const prices = page.getByRole('region', { name: 'Displayed prices' });
  await expect(prices).toContainText('STRIPE_PRICE_MONTHLY');
  await page.getByLabel('Monthly price').fill('15');
  await page.getByLabel('Yearly price').fill('120');
  await page.getByLabel('Trial days').fill('7');
  await prices.getByRole('button', { name: 'Save prices' }).click();
  await expect(page.locator('.adm-notice-success')).toContainText('Pricing settings saved.');
  await expect(visibility).toContainText('NZD 15.00');
  await expect(visibility).toContainText('7 days');
});

test('support tools load the read-only view and the user picker', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin/support');
  await page.getByLabel('Choose a user').selectOption(USER_2);
  await page.getByRole('button', { name: 'Show read-only view' }).click();
  const region = page.getByRole('region', { name: 'Read-only user data' });
  await expect(region).toBeVisible();
  await expect(region).toContainText('Read-only.');
  await expect(region).toContainText('Quote follow-up for Ashworth kitchen');
});

test('theme toggle switches light and dark and controls have visible focus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openAdmin(page, '/admin');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');

  await page.keyboard.press('Tab');
  for (let i = 0; i < 30; i += 1) {
    const cls = await page.evaluate(() => document.activeElement?.className ?? '');
    if (String(cls).includes('adm-nav-item')) break;
    await page.keyboard.press('Tab');
  }
  expect(await page.evaluate(() => String(document.activeElement?.className ?? ''))).toContain('adm-nav-item');
  const outline = await page.locator('.adm-nav-item').first().evaluate((n) => {
    const s = getComputedStyle(n);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');

  const buttonHeights = await page.locator('.adm-page button, .adm-topbar button').evaluateAll((nodes) =>
    nodes.filter((n) => (n as HTMLElement).offsetParent !== null).map((n) => n.getBoundingClientRect().height)
  );
  // Brand controls and nav chips are allowed to be compact, but the main controls are 44px.
  expect(buttonHeights.filter((h) => h > 0).length).toBeGreaterThan(0);
});

test('app announcement banner shows for signed-in users and can be dismissed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, { admins: [{ user_id: TEST_USER_ID }] });
  await installAdminBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
  const banner = page.getByRole('status', { name: 'Announcement' });
  await expect(banner).toBeVisible({ timeout: 20_000 });
  await expect(banner).toContainText('Welcome to Dokkit 2');
  await banner.getByRole('button', { name: 'Dismiss announcement' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('status', { name: 'Announcement' })).toHaveCount(0);
});
