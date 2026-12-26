import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { readJsonBody } from '@/lib/admin/guards';
import { logError } from '@/lib/logError';

const DEFAULT_FLAGS = [
  {
    key: 'announcements_enabled',
    label: 'Announcements banner',
    description: 'Show the newest active announcement to signed-in users in the app. This is the flag the app banner checks.',
    enabled: true,
    updatedAt: null as string | null,
  },
];

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  try {
    const { data, error } = await supabaseAdmin
      .from('admin_feature_flags')
      .select('key, label, description, enabled, updated_at')
      .order('key', { ascending: true });
    await writeAdminAudit({ actorId: access.userId, action: 'flags.list' });
    const flags = error || !data?.length
      ? DEFAULT_FLAGS
      : (data as any[]).map((f) => ({
          key: f.key,
          label: f.label,
          description: f.description,
          enabled: f.enabled === true,
          updatedAt: f.updated_at,
        }));
    return NextResponse.json({
      flags,
      persisted: !error,
      note: 'Each flag says where it takes effect. Plan gates are not a flag here: the billing gate is on and is set by the environment.',
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:flags:list', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load feature flags.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const access = await requireAdmin(req, 'flags.write');
  if (!access.ok) return access.response;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });
  const key = typeof body.key === 'string' ? body.key : '';
  if (!key) return NextResponse.json({ error: 'A flag key is required.' }, { status: 400 });
  if (typeof body.enabled !== 'boolean') return NextResponse.json({ error: 'Enabled must be true or false.' }, { status: 400 });
  const enabled = body.enabled;

  try {
    const { data: existing } = await supabaseAdmin
      .from('admin_feature_flags')
      .select('key, label, description, enabled')
      .eq('key', key)
      .maybeSingle();
    if (!existing) return NextResponse.json({ error: 'That flag does not exist.' }, { status: 404 });
    const before = { enabled: existing.enabled === true };

    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from('admin_feature_flags')
      .update({ enabled, updated_by: access.userId, updated_at: now })
      .eq('key', key);
    if (error) return NextResponse.json({ error: 'Could not save the flag. Apply the admin console migrations first.' }, { status: 500 });

    await writeAdminAudit({
      actorId: access.userId,
      action: 'flags.update',
      targetType: 'flag',
      targetId: key,
      targetLabel: (existing as any)?.label || key,
      before,
      after: { enabled },
    });

    return NextResponse.json({ ok: true, key, enabled });
  } catch (error) {
    await logError('server', 'admin:flags:update', error, { key }, access.userId);
    return NextResponse.json({ error: 'Could not save the flag.' }, { status: 500 });
  }
}
