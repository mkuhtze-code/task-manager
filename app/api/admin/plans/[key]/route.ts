import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { readJsonBody } from '@/lib/admin/guards';
import { loadPlans } from '../route';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ key: string }> };
const FEATURES = ['jobs', 'meetings', 'travel', 'calendar', 'team'];

export async function PUT(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'plans.write');
  if (!access.ok) return access.response;
  const { key } = await ctx.params;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
  if (!name || name.length > 80) return NextResponse.json({ error: 'A plan name is required (80 characters or fewer).' }, { status: 400 });
  if (summary.length > 300) return NextResponse.json({ error: 'The summary must be 300 characters or fewer.' }, { status: 400 });
  const active = body.active !== false;

  try {
    const { plans } = await loadPlans();
    const existing = plans.find((p) => p.key === key);
    if (!existing) return NextResponse.json({ error: 'That plan was not found.' }, { status: 404 });

    const incomingEnts = Array.isArray(body.entitlements) ? body.entitlements : null;
    const entitlements = incomingEnts
      ? FEATURES.map((feature) => {
          const hit = (incomingEnts as any[]).find((e) => e && e.feature === feature);
          const limitRaw = hit?.limitValue;
          const limitValue = limitRaw === null || limitRaw === undefined || limitRaw === '' ? null : Number(limitRaw);
          if (limitValue !== null && (!Number.isInteger(limitValue) || limitValue < 0)) return { bad: true as const };
          return { feature, enabled: hit?.enabled === true, limitValue };
        })
      : existing.entitlements;
    if (entitlements.some((e: any) => e.bad)) {
      return NextResponse.json({ error: 'Limits must be whole numbers of zero or more.' }, { status: 400 });
    }

    const before = { name: existing.name, summary: existing.summary, active: existing.active, entitlements: existing.entitlements };
    const after = { name, summary, active, entitlements };

    const tier = existing.tier;
    const limits = { ...existing.limits };
    const teamEnt = (entitlements as any[]).find((e) => e.feature === 'team');
    if (teamEnt) limits.team_seats = teamEnt.limitValue ?? 0;

    const { error: planError } = await supabaseAdmin
      .from('admin_plans')
      .upsert({ key, name, summary, tier, active, sort_order: existing.sortOrder, limits, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (planError) return NextResponse.json({ error: 'Could not save the plan. Apply the admin console migrations first.' }, { status: 500 });

    const rows = (entitlements as any[]).map((e) => ({ plan_key: key, feature: e.feature, enabled: e.enabled, limit_value: e.limitValue }));
    const { error: entError } = await supabaseAdmin.from('admin_plan_entitlements').upsert(rows, { onConflict: 'plan_key,feature' });
    if (entError) return NextResponse.json({ error: 'Could not save the plan entitlements.' }, { status: 500 });

    await writeAdminAudit({
      actorId: access.userId,
      action: 'plans.update',
      targetType: 'plan',
      targetId: key,
      targetLabel: name,
      before,
      after,
    });

    const { plans: updated } = await loadPlans();
    return NextResponse.json({ ok: true, plan: updated.find((p) => p.key === key) });
  } catch (error) {
    await logError('server', 'admin:plans:update', error, { key }, access.userId);
    return NextResponse.json({ error: 'Could not save the plan.' }, { status: 500 });
  }
}
