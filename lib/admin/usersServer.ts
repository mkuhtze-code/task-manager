import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { AdminUserRow } from '@/lib/admin/consoleData';
import { isAdminRole, isUserRole, type UserRole } from '@/lib/admin/permissions';

export type AdminUserRecord = AdminUserRow & {
  onboarded: boolean;
  lastSignInAt: string | null;
};

function planOf(raw: unknown): AdminUserRow['plan'] {
  return raw === 'premium' || raw === 'trusted_tester' ? raw : 'free';
}

/** Loads every user with role, plan, status and team memberships. */
export async function loadAdminUsers(): Promise<{
  users: AdminUserRecord[];
  error: string | null;
}> {
  const [authRes, statusRes, adminsRes, settingsRes, teamsRes, membersRes] = await Promise.all([
    supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    supabaseAdmin.from('account_status').select('user_id, status'),
    supabaseAdmin.from('admins').select('user_id, role'),
    supabaseAdmin.from('user_settings').select('user_id, account_tier, onboarded'),
    supabaseAdmin.from('teams').select('id, name, owner_id'),
    supabaseAdmin.from('team_members').select('team_id, user_id, role, status'),
  ]);

  if (authRes.error) return { users: [], error: 'Could not load users.' };

  const statusById = new Map((statusRes.data || []).map((r: any) => [r.user_id, r.status]));
  const adminRoleById = new Map<string, UserRole>();
  for (const row of (adminsRes.data || []) as any[]) {
    if (!isAdminRole(row.role)) adminRoleById.set(row.user_id, 'admin');
    else adminRoleById.set(row.user_id, row.role);
  }
  const settingsById = new Map((settingsRes.data || []).map((r: any) => [r.user_id, r]));
  const teamsById = new Map((teamsRes.data || []).map((r: any) => [r.id, r]));
  const teamsByUser = new Map<string, AdminUserRow['teams']>();
  for (const row of (membersRes.data || []) as any[]) {
    if (row.status && row.status !== 'active') continue;
    const team = teamsById.get(row.team_id);
    if (!team) continue;
    const list = teamsByUser.get(row.user_id) || [];
    list.push({ id: team.id, name: team.name, role: row.role === 'admin' ? 'admin' : 'member' });
    teamsByUser.set(row.user_id, list);
  }
  for (const team of teamsById.values() as any) {
    if (!team.owner_id) continue;
    const list = teamsByUser.get(team.owner_id) || [];
    if (!list.some((t) => t.id === team.id)) {
      list.push({ id: team.id, name: team.name, role: 'owner' });
      teamsByUser.set(team.owner_id, list);
    }
  }

  const users: AdminUserRecord[] = (authRes.data?.users || []).map((u: any) => {
    const settings: any = settingsById.get(u.id);
    const role = adminRoleById.get(u.id) || 'user';
    return {
      id: u.id,
      email: u.email ?? null,
      createdAt: u.created_at,
      status: statusById.get(u.id) === 'terminated' ? 'terminated' : 'active',
      role: isUserRole(role) ? role : 'user',
      plan: planOf(settings?.account_tier),
      onboarded: settings?.onboarded === true,
      teams: teamsByUser.get(u.id) || [],
      lastSignInAt: u.last_sign_in_at ?? null,
    };
  });

  return { users, error: null };
}

export function userLabel(user: { email?: string | null; id?: string }): string {
  return user.email || user.id || 'user';
}
