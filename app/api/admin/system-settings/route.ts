import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { readJsonBody } from '@/lib/admin/guards';
import { arePlanGatesOpen, PLAN_GATES_OPEN_FLAG } from '@/lib/billing/planGates';
import { logError } from '@/lib/logError';

const EDITABLE_KEYS = new Set(['team_seats_per_team']);

function posture() {
  return {
    planGatesOpen: arePlanGatesOpen(),
    billingGateEnforced: !arePlanGatesOpen(),
    planGatesFlag: PLAN_GATES_OPEN_FLAG,
    billingGateNote: 'The billing gate is on. Paid surfaces need a Dokkit plan; the owner account always has full access.',
    services: {
      pushConfigured: Boolean(process.env.VAPID_SUBJECT && process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
      rateLimitConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      mapsConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY),
      emailConfigured: Boolean(process.env.RESEND_API_KEY),
    },
    secretsNote: 'Secrets stay in environment variables and are never read back into the admin console.',
  };
}

const DEFAULT_SETTINGS = [
  { key: 'team_seats_per_team', value: { value: 5 }, description: 'Active seats allowed per team on a paid plan.', updatedAt: null },
  { key: 'plan_gates_open', value: { value: false }, description: 'Display only. The billing gate is set by the environment and is on by default.', updatedAt: null },
];

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  try {
    const { data, error } = await supabaseAdmin
      .from('admin_system_settings')
      .select('key, value, description, updated_at')
      .order('key', { ascending: true });
    await writeAdminAudit({ actorId: access.userId, action: 'settings.view' });
    return NextResponse.json({
      settings: error || !data?.length
        ? DEFAULT_SETTINGS
        : (data as any[]).map((s) => ({ key: s.key, value: s.value, description: s.description, updatedAt: s.updated_at })),
      persisted: !error,
      posture: posture(),
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:settings:view', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load system settings.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const access = await requireAdmin(req, 'settings.write');
  if (!access.ok) return access.response;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });
  const key = typeof body.key === 'string' ? body.key : '';
  const value = body.value;
  if (!EDITABLE_KEYS.has(key)) {
    return NextResponse.json({ error: 'This setting is not editable here.' }, { status: 400 });
  }

  let nextValue: Record<string, unknown>;
  if (key === 'team_seats_per_team') {
    const parsed = typeof value === 'number' ? value : Number((value as any)?.value ?? value);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 50) {
      return NextResponse.json({ error: 'Enter a whole number from 0 to 50.' }, { status: 400 });
    }
    nextValue = { value: parsed };
  } else {
    nextValue = { value };
  }

  try {
    const { data: existing } = await supabaseAdmin
      .from('admin_system_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    const before = { value: existing?.value ?? null };
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from('admin_system_settings')
      .upsert({ key, value: nextValue, updated_by: access.userId, updated_at: now }, { onConflict: 'key' });
    if (error) return NextResponse.json({ error: 'Could not save the setting. Apply the admin console migrations first.' }, { status: 500 });

    await writeAdminAudit({
      actorId: access.userId,
      action: 'settings.update',
      targetType: 'setting',
      targetId: key,
      targetLabel: key,
      before,
      after: { value: nextValue },
    });

    return NextResponse.json({ ok: true, key, value: nextValue });
  } catch (error) {
    await logError('server', 'admin:settings:update', error, { key }, access.userId);
    return NextResponse.json({ error: 'Could not save the setting.' }, { status: 500 });
  }
}
