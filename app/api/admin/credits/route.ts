import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  try {
    const { users } = await loadAdminUsers();
    const emailById = new Map(users.map((u) => [u.id, u.email || u.id]));
    const [creditsRes, ledgerRes] = await Promise.all([
      supabaseAdmin.from('admin_credits').select('user_id, balance, updated_at').order('updated_at', { ascending: false }).limit(500),
      supabaseAdmin.from('admin_credit_ledger').select('id, user_id, delta, reason, actor_id, created_at').order('created_at', { ascending: false }).limit(50),
    ]);

    if (creditsRes.error) {
      await writeAdminAudit({ actorId: access.userId, action: 'credits.list', metadata: { persisted: false } });
      return NextResponse.json({
        persisted: false,
        balances: [],
        ledger: [],
        note: 'No credit records yet. Apply the admin console migrations to store balances.',
        generatedAt: new Date().toISOString(),
      });
    }

    await writeAdminAudit({
      actorId: access.userId,
      action: 'credits.list',
      metadata: { balances: (creditsRes.data || []).length },
    });

    return NextResponse.json({
      persisted: true,
      balances: (creditsRes.data || []).map((c: any) => ({
        userId: c.user_id,
        email: emailById.get(c.user_id) || null,
        balance: c.balance,
        updatedAt: c.updated_at,
      })),
      ledger: (ledgerRes.data || []).map((l: any) => ({
        id: l.id,
        userId: l.user_id,
        email: emailById.get(l.user_id) || null,
        delta: l.delta,
        reason: l.reason,
        actorEmail: l.actor_id ? emailById.get(l.actor_id) || null : null,
        createdAt: l.created_at,
      })),
      note: 'Credits are a record only. The billing gate stays off and nothing charges or blocks on a balance.',
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:credits:list', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load credits.' }, { status: 500 });
  }
}
