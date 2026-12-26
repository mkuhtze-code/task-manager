import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { maskEmail } from '@/lib/admin/privacy';
import { logError } from '@/lib/logError';

const PAGE_LIMIT_MAX = 100;
const DEFAULT_LIMIT = 50;

const ACTION_FILTERS = [
  'all',
  'users',
  'teams',
  'plans',
  'credits',
  'announcements',
  'settings',
  'flags',
  'pricing',
  'feedback',
  'activity',
  'overview',
  'fcm',
  'errors',
  'audit',
  'admin_access',
] as const;

type ActionFilter = (typeof ACTION_FILTERS)[number];

function isActionFilter(value: string): value is ActionFilter {
  return (ACTION_FILTERS as readonly string[]).includes(value);
}

function parsePageParam(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function actionMatchesFilter(action: string, filter: ActionFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'users') return action.startsWith('users.');
  if (filter === 'teams') return action.startsWith('teams.');
  if (filter === 'plans') return action.startsWith('plans.');
  if (filter === 'credits') return action.startsWith('credits.');
  if (filter === 'announcements') return action.startsWith('announcements.');
  if (filter === 'settings') return action.startsWith('settings.');
  if (filter === 'flags') return action.startsWith('flags.');
  if (filter === 'pricing') return action.startsWith('pricing.');
  if (filter === 'feedback') return action.startsWith('feedback.');
  if (filter === 'activity') return action.startsWith('activity.');
  if (filter === 'overview') return action.startsWith('overview.');
  if (filter === 'fcm') return action.startsWith('fcm.');
  if (filter === 'errors') return action.startsWith('errors.');
  if (filter === 'audit') return action.startsWith('audit.');
  if (filter === 'admin_access') return action.startsWith('admin_access.');
  return true;
}

export type AuditLogEvent = {
  id: string;
  action: string;
  actorId: string | null;
  actorLabel: string;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  before: unknown;
  after: unknown;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  const params = req.nextUrl.searchParams;
  const filterParam = params.get('filter') ?? 'all';
  const filter: ActionFilter = isActionFilter(filterParam) ? filterParam : 'all';
  const actor = (params.get('actor') || '').trim().toLowerCase();
  const targetType = (params.get('targetType') || '').trim().toLowerCase();
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const offset = parsePageParam(params.get('offset'), 0, 0, 1_000_000);
  const limit = parsePageParam(params.get('limit'), DEFAULT_LIMIT, 1, PAGE_LIMIT_MAX);

  try {
    const fetchCap = filter === 'all' && !actor && !targetType && !from && !to ? Math.min(1000, offset + limit) : 1000;

    const { data, error } = await supabaseAdmin
      .from('admin_audit_events')
      .select('id,actor_id,action,target_type,target_id,target_label,before_value,after_value,metadata,created_at')
      .order('created_at', { ascending: false })
      .limit(fetchCap);

    if (error) throw error;

    const rows = (data || []) as any[];
    const actorIds = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
    const emailById = new Map<string, string | null>();

    if (actorIds.length > 0) {
      const { data: authData } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      for (const u of authData?.users || []) {
        if (actorIds.includes(u.id)) emailById.set(u.id, u.email ?? null);
      }
    }

    const fromMs = from ? Date.parse(from) : NaN;
    const toMs = to ? Date.parse(to) + 24 * 60 * 60 * 1000 - 1 : NaN;

    const filtered = rows.filter((r) => {
      if (!actionMatchesFilter(r.action, filter)) return false;
      if (actor) {
        const email = (r.actor_id ? emailById.get(r.actor_id) ?? '' : '').toLowerCase();
        if (!email.includes(actor) && !(r.actor_id || '').toLowerCase().includes(actor)) return false;
      }
      if (targetType && (r.target_type || '').toLowerCase() !== targetType) return false;
      const t = Date.parse(r.created_at);
      if (Number.isFinite(fromMs) && t < fromMs) return false;
      if (Number.isFinite(toMs) && t > toMs) return false;
      return true;
    });
    const page = filtered.slice(offset, offset + limit);

    const events: AuditLogEvent[] = page.map((r) => ({
      id: r.id,
      action: r.action,
      actorId: r.actor_id,
      actorLabel: r.actor_id ? maskEmail(emailById.get(r.actor_id) ?? null) : 'unknown',
      targetType: r.target_type,
      targetId: r.target_id,
      targetLabel: r.target_label ?? null,
      before: r.before_value ?? null,
      after: r.after_value ?? null,
      metadata: (r.metadata as Record<string, unknown> | null) ?? null,
      createdAt: r.created_at,
    }));

    await writeAdminAudit({
      actorId: access.userId,
      action: 'audit.list',
      metadata: { filter, actor: actor || null, targetType: targetType || null, offset, limit, returned: events.length },
    });

    return NextResponse.json({
      events,
      total: filtered.length,
      offset,
      limit,
      hasMore: offset + events.length < filtered.length,
      filter,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:audit-log', error, { filter }, access.userId);
    return NextResponse.json({ error: 'Could not load the audit log.' }, { status: 500 });
  }
}
