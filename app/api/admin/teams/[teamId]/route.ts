import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ teamId: string }> };

export async function GET(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  const { teamId } = await ctx.params;

  try {
    const { data: team, error } = await supabaseAdmin
      .from('teams')
      .select('id, name, owner_id, created_at')
      .eq('id', teamId)
      .maybeSingle();
    if (error) throw error;
    if (!team) return NextResponse.json({ error: 'That team was not found.' }, { status: 404 });

    const { users } = await loadAdminUsers();
    const byId = new Map(users.map((u) => [u.id, u]));

    const [membersRes, activityRes] = await Promise.all([
      supabaseAdmin
        .from('team_members')
        .select('team_id, user_id, role, status, joined_at')
        .eq('team_id', teamId),
      supabaseAdmin
        .from('team_activity')
        .select('id, actor_id, target_user_id, action, role, created_at')
        .eq('team_id', teamId)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    const members = (membersRes.data || []).map((m: any) => ({
      userId: m.user_id,
      email: byId.get(m.user_id)?.email ?? null,
      plan: byId.get(m.user_id)?.plan ?? 'free',
      teamRole: m.role,
      status: m.status,
      joinedAt: m.joined_at,
      isOwner: m.user_id === team.owner_id,
    }));
    const owner = byId.get(team.owner_id);
    if (owner && !members.some((m) => m.userId === owner.id)) {
      members.unshift({
        userId: owner.id,
        email: owner.email,
        plan: owner.plan,
        teamRole: 'owner' as any,
        status: 'active',
        joinedAt: team.created_at,
        isOwner: true,
      });
    }
    members.sort((a, b) => {
      const rank = (m: any) => (m.isOwner ? 0 : m.teamRole === 'admin' ? 1 : 2);
      return rank(a) - rank(b);
    });

    const activity = (activityRes.data || []).map((a: any) => ({
      id: a.id,
      action: a.action,
      actorEmail: byId.get(a.actor_id)?.email ?? null,
      targetEmail: a.target_user_id ? byId.get(a.target_user_id)?.email ?? null : null,
      role: a.role,
      createdAt: a.created_at,
    }));

    await writeAdminAudit({
      actorId: access.userId,
      action: 'teams.view',
      targetType: 'team',
      targetId: team.id,
      targetLabel: team.name,
    });

    return NextResponse.json({
      team: {
        id: team.id,
        name: team.name,
        ownerId: team.owner_id,
        ownerEmail: owner?.email ?? null,
        createdAt: team.created_at,
        seatsUsed: members.filter((m) => m.status === 'active').length,
        seatLimit: 5,
      },
      members,
      activity,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:teams:detail', error, { teamId }, access.userId);
    return NextResponse.json({ error: 'Could not load this team.' }, { status: 500 });
  }
}
