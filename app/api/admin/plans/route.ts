import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { logError } from '@/lib/logError';

export type PlanRow = {
  key: string;
  name: string;
  summary: string;
  tier: 'free' | 'premium' | 'trusted_tester';
  active: boolean;
  sortOrder: number;
  limits: Record<string, unknown>;
  entitlements: { feature: string; enabled: boolean; limitValue: number | null }[];
};

export const DEFAULT_PLANS: PlanRow[] = [
  {
    key: 'free',
    name: 'Free',
    summary: 'Today, tasks, Reality Check, and core planning.',
    tier: 'free',
    active: true,
    sortOrder: 1,
    limits: { team_seats: 0, max_teams: 0 },
    entitlements: [
      { feature: 'jobs', enabled: false, limitValue: null },
      { feature: 'meetings', enabled: false, limitValue: null },
      { feature: 'travel', enabled: false, limitValue: null },
      { feature: 'calendar', enabled: false, limitValue: null },
      { feature: 'team', enabled: false, limitValue: 0 },
    ],
  },
  {
    key: 'premium',
    name: 'Dokkit',
    summary: 'Jobs, Meetings, Travel, and calendar integration.',
    tier: 'premium',
    active: true,
    sortOrder: 2,
    limits: { team_seats: 5, max_teams: 1 },
    entitlements: [
      { feature: 'jobs', enabled: true, limitValue: null },
      { feature: 'meetings', enabled: true, limitValue: null },
      { feature: 'travel', enabled: true, limitValue: null },
      { feature: 'calendar', enabled: true, limitValue: null },
      { feature: 'team', enabled: true, limitValue: 5 },
    ],
  },
  {
    key: 'trusted_tester',
    name: 'Trusted tester',
    summary: 'Full access while testing.',
    tier: 'trusted_tester',
    active: true,
    sortOrder: 3,
    limits: { team_seats: 5, max_teams: 1 },
    entitlements: [
      { feature: 'jobs', enabled: true, limitValue: null },
      { feature: 'meetings', enabled: true, limitValue: null },
      { feature: 'travel', enabled: true, limitValue: null },
      { feature: 'calendar', enabled: true, limitValue: null },
      { feature: 'team', enabled: true, limitValue: 5 },
    ],
  },
];

export async function loadPlans(): Promise<{ plans: PlanRow[]; persisted: boolean }> {
  const [plansRes, entRes] = await Promise.all([
    supabaseAdmin.from('admin_plans').select('key, name, summary, tier, active, sort_order, limits').order('sort_order', { ascending: true }),
    supabaseAdmin.from('admin_plan_entitlements').select('plan_key, feature, enabled, limit_value'),
  ]);
  if (plansRes.error || entRes.error || !plansRes.data?.length) {
    return { plans: DEFAULT_PLANS, persisted: false };
  }
  const entByPlan = new Map<string, PlanRow['entitlements']>();
  for (const e of entRes.data as any[]) {
    const list = entByPlan.get(e.plan_key) || [];
    list.push({ feature: e.feature, enabled: e.enabled === true, limitValue: e.limit_value ?? null });
    entByPlan.set(e.plan_key, list);
  }
  const order = ['jobs', 'meetings', 'travel', 'calendar', 'team'];
  const plans = (plansRes.data as any[]).map((p) => ({
    key: p.key,
    name: p.name,
    summary: p.summary || '',
    tier: p.tier,
    active: p.active !== false,
    sortOrder: p.sort_order ?? 0,
    limits: (p.limits && typeof p.limits === 'object' ? p.limits : {}) as Record<string, unknown>,
    entitlements: (entByPlan.get(p.key) || []).sort((a, b) => order.indexOf(a.feature) - order.indexOf(b.feature)),
  }));
  return { plans, persisted: true };
}

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  try {
    const { plans, persisted } = await loadPlans();
    await writeAdminAudit({ actorId: access.userId, action: 'plans.list', metadata: { count: plans.length } });
    return NextResponse.json({
      plans,
      persisted,
      billingGate: 'on',
      note: 'The billing gate is on. Paid surfaces need a Dokkit plan; the owner account always has full access.',
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:plans:list', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load plans.' }, { status: 500 });
  }
}
