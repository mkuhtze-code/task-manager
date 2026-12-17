import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { guardDestructive, readJsonBody } from '@/lib/admin/guards';
import { validateCreditAdjustment } from '@/lib/admin/consoleData';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ userId: string }> };

export async function POST(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'credits.write');
  if (!access.ok) return access.response;
  const { userId } = await ctx.params;

  const guard = await guardDestructive(access.userId, 'credits');
  if (guard) return guard;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });

  try {
    const { users } = await loadAdminUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });

    const { data: current } = await supabaseAdmin
      .from('admin_credits')
      .select('balance')
      .eq('user_id', userId)
      .maybeSingle();
    const currentBalance = typeof current?.balance === 'number' ? current.balance : 0;

    const check = validateCreditAdjustment(body, currentBalance);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

    const now = new Date().toISOString();
    const { error: upError } = await supabaseAdmin
      .from('admin_credits')
      .upsert({ user_id: userId, balance: check.next, updated_at: now }, { onConflict: 'user_id' });
    if (upError) return NextResponse.json({ error: 'Could not save the balance. Apply the admin console migrations first.' }, { status: 500 });

    const { error: ledgerError } = await supabaseAdmin.from('admin_credit_ledger').insert({
      user_id: userId,
      delta: check.delta,
      reason: check.reason,
      actor_id: access.userId,
    });
    if (ledgerError) {
      // Roll the balance back so the ledger and balance never disagree.
      await supabaseAdmin
        .from('admin_credits')
        .upsert({ user_id: userId, balance: currentBalance, updated_at: now }, { onConflict: 'user_id' });
      return NextResponse.json({ error: 'Could not record the credit change.' }, { status: 500 });
    }

    await writeAdminAudit({
      actorId: access.userId,
      action: 'credits.adjust',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email || userId,
      before: { balance: currentBalance },
      after: { balance: check.next, delta: check.delta, reason: check.reason },
    });

    return NextResponse.json({ ok: true, balance: check.next });
  } catch (error) {
    await logError('server', 'admin:credits:adjust', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not save the balance.' }, { status: 500 });
  }
}
