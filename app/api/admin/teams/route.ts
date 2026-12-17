import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

export const TEAM_SEAT_LIMIT = 5;

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  try {
    const { users } = await loadAdminUsers();
    const emailById = new Map(users.map((u) => [u.id, u.email || u.id]));
    const planById = new Map(users.map((u) => [u.id, u.plan]));

    const [teamsRes, membersRes, activityRes] = await Promise.all([
      supabaseAdmin.from('teams').select('id, name, owner_id, created_at').order('created_at', { ascending: false }),
      supabaseAdmin.from('team_members').select('team_id, user_id, role, status, joined_at'),
      supabaseAdmin.from('team_activity').select('team_id, created_at').order('created_at', { ascending: false }).limit(500),
    ]);
    if (teamsRes.error) return NextResponse.json({ error: 'Could not load teams.' }, { status: 500 });

    const membersByTeam = new Map<string, any[]>();
    for (const m of membersRes.data || []) {
      const list = membersByTeam.get(m.team_id) || [];
      list.push(m);
      membersByTeam.set(m.team_id, list);
    }
    const lastActivityByTeam = new Map<string, string>();
    for (const a of activityRes.data || []) {
      if (!lastActivityByTeam.has(a.team_id)) lastActivityByTeam.set(a.team_id, a.created_at);
    }

    const teams = (teamsRes.data || []).map((t: any) => {
      const members = membersByTeam.get(t.id) || [];
      const active = members.filter((m) => m.status === 'active');
      const invited = members.filter((m) => m.status === 'invited');
      return {
        id: t.id,
        name: t.name,
        ownerId: t.owner_id,
        ownerEmail: emailById.get(t.owner_id) || null,
        ownerPlan: planById.get(t.owner_id) || 'free',
        createdAt: t.created_at,
        memberCount: active.length,
        pendingInvites: invited.length,
        seatsUsed: active.length,
        seatLimit: TEAM_SEAT_LIMIT,
        lastActivityAt: lastActivityByTeam.get(t.id) || null,
      };
    });

    await writeAdminAudit({
      actorId: access.userId,
      action: 'teams.list',
      metadata: { count: teams.length },
    });

    return NextResponse.json({ teams, seatLimit: TEAM_SEAT_LIMIT, generatedAt: new Date().toISOString() });
  } catch (error) {
    await logError('server', 'admin:teams:list', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load teams.' }, { status: 500 });
  }
}
