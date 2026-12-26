import { supabaseAdmin } from '@/lib/supabaseAdmin';

export type AdminAuditAction =
  | 'users.list'
  | 'users.view'
  | 'users.status_change'
  | 'users.role_change'
  | 'users.plan_change'
  | 'users.delete'
  | 'users.signin_link'
  | 'users.export'
  | 'users.data_view'
  | 'feedback.list'
  | 'feedback.reply'
  | 'activity.list'
  | 'overview.view'
  | 'fcm.test_send'
  | 'errors.list'
  | 'errors.resolve'
  | 'audit.list'
  | 'admin_access.list'
  | 'product_snapshot.view'
  | 'system_snapshot.view'
  | 'storage_snapshot.view'
  | 'teams.list'
  | 'teams.view'
  | 'teams.member_remove'
  | 'teams.invite_cancel'
  | 'teams.member_role'
  | 'plans.list'
  | 'plans.update'
  | 'credits.list'
  | 'credits.adjust'
  | 'analytics.view'
  | 'settings.view'
  | 'settings.update'
  | 'flags.list'
  | 'flags.update'
  | 'pricing.view'
  | 'pricing.update'
  | 'announcements.list'
  | 'announcements.create'
  | 'announcements.update'
  | 'announcements.delete'
  | 'search.query';

/**
 * Best-effort write to admin_audit_events. Never throws to the caller —
 * audit failure must not block the admin action itself, but is logged.
 * before/after hold the changed values only, never secrets or links.
 */
export async function writeAdminAudit(input: {
  actorId: string;
  action: AdminAuditAction | string;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    const row: Record<string, unknown> = {
      actor_id: input.actorId,
      action: input.action,
      target_type: input.targetType ?? null,
      target_id: input.targetId ?? null,
      metadata: input.metadata ?? null,
    };
    if (input.targetLabel !== undefined) row.target_label = input.targetLabel;
    if (input.before !== undefined) row.before_value = input.before ?? null;
    if (input.after !== undefined) row.after_value = input.after ?? null;

    const { error } = await supabaseAdmin.from('admin_audit_events').insert(row);
    if (error && /column/i.test(error.message || '')) {
      // Before the audit-column migration runs, fall back to the base columns
      // and keep the changed values in metadata so nothing is lost.
      const fallback = {
        actor_id: input.actorId,
        action: input.action,
        target_type: input.targetType ?? null,
        target_id: input.targetId ?? null,
        metadata: {
          ...(input.metadata ?? {}),
          ...(input.targetLabel !== undefined ? { targetLabel: input.targetLabel } : {}),
          ...(input.before !== undefined ? { before: input.before } : {}),
          ...(input.after !== undefined ? { after: input.after } : {}),
        },
      };
      const retry = await supabaseAdmin.from('admin_audit_events').insert(fallback);
      if (retry.error) console.error('admin_audit_events write failed:', retry.error.message);
      return;
    }
    if (error) {
      console.error('admin_audit_events write failed:', error.message);
    }
  } catch (err) {
    console.error('admin_audit_events write failed:', err);
  }
}
