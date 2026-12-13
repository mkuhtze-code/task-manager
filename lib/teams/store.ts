import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type {
  TeamActivityAction,
  TeamActivityRow,
  TeamMemberRow,
  TeamReadStore,
  TeamRole,
  TeamRow,
} from './readModel';

export interface TeamSettings {
  account_tier?: string | null;
  billing_status?: string | null;
}

export interface TeamUserIdentity {
  userId: string;
  email: string | null;
  displayName: string | null;
}

/** The one write the invite route makes: a row in the invited state. */
export interface TeamMemberWrite {
  team_id: string;
  user_id: string;
  role: TeamRole;
  status: 'invited';
}

export type AcceptInviteResult =
  | { outcome: 'joined'; member: TeamMemberRow }
  | { outcome: 'full' }
  | { outcome: 'not_invited' }
  | { outcome: 'already_active' }
  | { outcome: 'not_found' };

/**
 * The reads and writes the team service needs. The read model interface stays
 * narrow; this one adds plan settings and membership writes.
 */
export interface TeamStore extends TeamReadStore {
  getSettings(userId: string): Promise<TeamSettings | null>;
  findUserIdByEmail(email: string): Promise<string | null>;
  insertTeam(input: {
    name: string;
    owner_id: string;
    /** Legacy live column: the live `teams` table declares it NOT NULL. */
    created_by: string;
  }): Promise<TeamRow>;
  getMembership(teamId: string, userId: string): Promise<TeamMemberRow | null>;
  getUserIdentities(userIds: string[]): Promise<TeamUserIdentity[]>;
  upsertMember(input: TeamMemberWrite): Promise<TeamMemberRow>;
  updateMemberRole(input: {
    team_id: string;
    user_id: string;
    role: TeamRole;
  }): Promise<TeamMemberRow | null>;
  removeMember(input: { team_id: string; user_id: string }): Promise<boolean>;
  cancelInvite(input: { team_id: string; user_id: string }): Promise<boolean>;
  acceptInvite(input: {
    team_id: string;
    user_id: string;
    max_seats: number;
  }): Promise<AcceptInviteResult>;
  listTeamActivity(
    teamId: string,
    limit: number
  ): Promise<TeamActivityRow[]>;
  recordTeamActivity(input: {
    team_id: string;
    actor_id: string;
    target_user_id: string | null;
    action: TeamActivityAction;
    role: TeamRole | null;
  }): Promise<void>;
}

const MEMBER_COLUMNS = 'team_id,user_id,role,status,joined_at';
const ACTIVITY_COLUMNS =
  'id,team_id,actor_id,target_user_id,action,role,created_at';

/**
 * Service-role store for the team routes. RLS is not the guard here: the
 * service checks the caller, the plan and the seat count before it writes.
 */
export function createSupabaseTeamStore(
  admin: SupabaseClient = supabaseAdmin
): TeamStore {
  return {
    async listMembershipsForUser(userId) {
      const { data, error } = await admin
        .from('team_members')
        .select(MEMBER_COLUMNS)
        .eq('user_id', userId);
      if (error) throw error;
      return (data ?? []) as TeamMemberRow[];
    },

    async listTeamsOwnedBy(userId) {
      const { data, error } = await admin
        .from('teams')
        .select('id,name,owner_id')
        .eq('owner_id', userId);
      if (error) throw error;
      return (data ?? []) as TeamRow[];
    },

    async listTeams(teamIds) {
      if (teamIds.length === 0) return [];
      const { data, error } = await admin
        .from('teams')
        .select('id,name,owner_id')
        .in('id', teamIds);
      if (error) throw error;
      return (data ?? []) as TeamRow[];
    },

    async listTeamMembers(teamIds) {
      if (teamIds.length === 0) return [];
      const { data, error } = await admin
        .from('team_members')
        .select(MEMBER_COLUMNS)
        .in('team_id', teamIds);
      if (error) throw error;
      return (data ?? []) as TeamMemberRow[];
    },

    async getSettings(userId) {
      const { data, error } = await admin
        .from('user_settings')
        .select('account_tier,billing_status')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;
      return (data as TeamSettings | null) ?? null;
    },

    async findUserIdByEmail(email) {
      const target = email.trim().toLowerCase();
      let page = 1;
      for (;;) {
        const { data, error } = await admin.auth.admin.listUsers({
          page,
          perPage: 1000,
        });
        if (error) throw error;
        const match = (data?.users ?? []).find(
          (user) => (user.email ?? '').toLowerCase() === target
        );
        if (match) return match.id;
        const next = data?.nextPage;
        if (!next) return null;
        page = next;
      }
    },

    async insertTeam(input) {
      const { data, error } = await admin
        .from('teams')
        .insert(input)
        .select('id,name,owner_id')
        .single();
      if (error) throw error;
      return data as TeamRow;
    },

    async getMembership(teamId, userId) {
      const { data, error } = await admin
        .from('team_members')
        .select(MEMBER_COLUMNS)
        .eq('team_id', teamId)
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;
      return (data as TeamMemberRow | null) ?? null;
    },

    async getUserIdentities(userIds) {
      if (userIds.length === 0) return [];
      return Promise.all(
        userIds.map(async (userId) => {
          const { data, error } = await admin.auth.admin.getUserById(userId);
          if (error || !data.user) {
            return { userId, email: null, displayName: null };
          }
          const metadata = data.user.user_metadata as Record<string, unknown> | null;
          const rawName =
            typeof metadata?.full_name === 'string'
              ? metadata.full_name
              : typeof metadata?.name === 'string'
                ? metadata.name
                : null;
          return {
            userId,
            email: data.user.email ?? null,
            displayName: rawName?.trim() || null,
          };
        })
      );
    },

    async upsertMember(input) {
      const { data, error } = await admin
        .from('team_members')
        .upsert(input, { onConflict: 'team_id,user_id' })
        .select(MEMBER_COLUMNS)
        .single();
      if (error) throw error;
      return data as TeamMemberRow;
    },

    async updateMemberRole(input) {
      const { data, error } = await admin
        .from('team_members')
        .update({ role: input.role })
        .eq('team_id', input.team_id)
        .eq('user_id', input.user_id)
        .eq('status', 'active')
        .select(MEMBER_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      return (data as TeamMemberRow | null) ?? null;
    },

    async removeMember(input) {
      const { data, error } = await admin
        .from('team_members')
        .update({ status: 'removed' })
        .eq('team_id', input.team_id)
        .eq('user_id', input.user_id)
        .eq('status', 'active')
        .select('user_id')
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },

    async cancelInvite(input) {
      const { data, error } = await admin
        .from('team_members')
        .update({ status: 'removed' })
        .eq('team_id', input.team_id)
        .eq('user_id', input.user_id)
        .eq('status', 'invited')
        .select('user_id')
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },

    async listTeamActivity(teamId, limit) {
      const { data, error } = await admin
        .from('team_activity')
        .select(ACTIVITY_COLUMNS)
        .eq('team_id', teamId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as TeamActivityRow[];
    },

    async recordTeamActivity(input) {
      const { error } = await admin.from('team_activity').insert(input);
      if (error) throw error;
    },

    async acceptInvite(input) {
      const { data, error } = await admin.rpc('accept_team_invite', {
        p_team_id: input.team_id,
        p_user_id: input.user_id,
        p_max_seats: input.max_seats,
      });
      if (error) throw error;

      const payload = data as {
        outcome?: string;
        member?: TeamMemberRow;
      } | null;
      switch (payload?.outcome) {
        case 'joined':
          if (!payload.member) {
            throw new Error('accept_team_invite returned no member row');
          }
          return { outcome: 'joined', member: payload.member };
        case 'full':
          return { outcome: 'full' };
        case 'not_invited':
          return { outcome: 'not_invited' };
        case 'already_active':
          return { outcome: 'already_active' };
        case 'not_found':
          return { outcome: 'not_found' };
        default:
          throw new Error(
            `accept_team_invite returned an unknown outcome: ${String(payload?.outcome)}`
          );
      }
    },
  };
}
