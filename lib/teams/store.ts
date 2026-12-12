import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { TeamMemberRow, TeamReadStore, TeamRow } from './readModel';

export interface TeamSettings {
  account_tier?: string | null;
  billing_status?: string | null;
}

/**
 * The writes and reads the create and invite service needs. The read model
 * interface stays narrow; this one adds plan settings and membership writes.
 */
export interface TeamStore extends TeamReadStore {
  getSettings(userId: string): Promise<TeamSettings | null>;
  countOwnedTeams(userId: string): Promise<number>;
  findUserIdByEmail(email: string): Promise<string | null>;
  insertTeam(input: { name: string; owner_id: string }): Promise<TeamRow>;
  getMembership(teamId: string, userId: string): Promise<TeamMemberRow | null>;
  insertMember(input: {
    team_id: string;
    user_id: string;
    role: string;
    status: string;
  }): Promise<TeamMemberRow>;
  updateMember(input: {
    team_id: string;
    user_id: string;
    role: string;
    status: string;
  }): Promise<TeamMemberRow | null>;
}

const MEMBER_COLUMNS = 'team_id,user_id,role,status,joined_at';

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

    async countOwnedTeams(userId) {
      const { count, error } = await admin
        .from('teams')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', userId);
      if (error) throw error;
      return count ?? 0;
    },

    async findUserIdByEmail(email) {
      const target = email.trim().toLowerCase();
      for (let page = 1; page <= 10; page += 1) {
        const { data, error } = await admin.auth.admin.listUsers({
          page,
          perPage: 1000,
        });
        if (error) throw error;
        const users = data?.users ?? [];
        const match = users.find(
          (user) => (user.email ?? '').toLowerCase() === target
        );
        if (match) return match.id;
        if (users.length < 1000) return null;
      }
      return null;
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

    async insertMember(input) {
      const { data, error } = await admin
        .from('team_members')
        .insert(input)
        .select(MEMBER_COLUMNS)
        .single();
      if (error) throw error;
      return data as TeamMemberRow;
    },

    async updateMember(input) {
      const { data, error } = await admin
        .from('team_members')
        .update({ role: input.role, status: input.status })
        .eq('team_id', input.team_id)
        .eq('user_id', input.user_id)
        .select(MEMBER_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      return (data as TeamMemberRow | null) ?? null;
    },
  };
}
