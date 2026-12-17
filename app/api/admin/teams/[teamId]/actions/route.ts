import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { cleanText, guardDestructive, readJsonBody } from '@/lib/admin/guards';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ teamId: string }> };

/**
 * Safe admin team actions. The owner is protected: ownership is never moved
 * here and a team owner cannot be removed through this route.
 */
export async function POST(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'teams.write');
  if (!access.ok) return access.response;
  const { teamId } = await ctx.params;

  const guard = await guardDestructive(access.userId, 'team');
  if (guard) return guard;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });
  const action = cleanText(body.action, 40);
  const targetUserId = cleanText(body.userId, 80);
  if (!targetUserId) return NextResponse.json({ error: 'A member is required.' }, { status: 400 });

  try {
    const { data: team } = await supabaseAdmin
      .from('teams')
      .select('id, name, owner_id')
      .eq('id', teamId)
      .maybeSingle();
    if (!team) return NextResponse.json({ error: 'That team was not found.' }, { status: 404 });
    if (team.owner_id === targetUserId) {
      return NextResponse.json({ error: 'The team owner cannot be changed here.' }, { status: 400 });
    }

    const { data: member } = await supabaseAdmin
      .from('team_members')
      .select('team_id, user_id, role, status')
      .eq('team_id', teamId)
      .eq('user_id', targetUserId)
      .maybeSingle();
    if (!member) return NextResponse.json({ error: 'That member was not found on this team.' }, { status: 404 });

    const before = { role: member.role, status: member.status };

    if (action === 'remove_member') {
      if (member.status !== 'active') return NextResponse.json({ error: 'This member is not active.' }, { status: 400 });
      const { error } = await supabaseAdmin
        .from('team_members')
        .update({ status: 'removed' })
        .eq('team_id', teamId)
        .eq('user_id', targetUserId);
      if (error) throw error;
      await writeAdminAudit({
        actorId: access.userId,
        action: 'teams.member_remove',
        targetType: 'team',
        targetId: teamId,
        targetLabel: team.name,
        before,
        after: { role: member.role, status: 'removed' },
        metadata: { userId: targetUserId },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'cancel_invite') {
      if (member.status !== 'invited') return NextResponse.json({ error: 'This member has no pending invite.' }, { status: 400 });
      const { error } = await supabaseAdmin
        .from('team_members')
        .update({ status: 'removed' })
        .eq('team_id', teamId)
        .eq('user_id', targetUserId);
      if (error) throw error;
      await writeAdminAudit({
        actorId: access.userId,
        action: 'teams.invite_cancel',
        targetType: 'team',
        targetId: teamId,
        targetLabel: team.name,
        before,
        after: { role: member.role, status: 'removed' },
        metadata: { userId: targetUserId },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'set_role') {
      const role = body.role === 'admin' || body.role === 'member' ? body.role : null;
      if (!role) return NextResponse.json({ error: 'Choose admin or member.' }, { status: 400 });
      if (member.status !== 'active') return NextResponse.json({ error: 'Only an active member can change role.' }, { status: 400 });
      const { error } = await supabaseAdmin
        .from('team_members')
        .update({ role })
        .eq('team_id', teamId)
        .eq('user_id', targetUserId);
      if (error) throw error;
      await writeAdminAudit({
        actorId: access.userId,
        action: 'teams.member_role',
        targetType: 'team',
        targetId: teamId,
        targetLabel: team.name,
        before,
        after: { role, status: member.status },
        metadata: { userId: targetUserId },
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown team action.' }, { status: 400 });
  } catch (error) {
    await logError('server', 'admin:teams:action', error, { teamId, action }, access.userId);
    return NextResponse.json({ error: 'Could not complete this team action.' }, { status: 500 });
  }
}
