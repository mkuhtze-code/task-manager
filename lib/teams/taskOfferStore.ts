import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { TeamMemberRow, TeamRow } from './readModel';
import type { TaskOfferRow, TaskOfferStore } from './taskOffers';

const OFFER_COLUMNS =
  'id,team_id,created_by,target_user_id,title,notes,suggested_mins,status,resulting_task_id,created_at,resolved_at';

/**
 * Service-role store for task offers. RLS is not the guard here: the service
 * checks the caller, the team role and the offer owner before it writes.
 */
export function createSupabaseTaskOfferStore(
  admin: SupabaseClient = supabaseAdmin
): TaskOfferStore {
  return {
    async getTeam(teamId) {
      const { data, error } = await admin
        .from('teams')
        .select('id,name,owner_id')
        .eq('id', teamId)
        .maybeSingle();
      if (error) throw error;
      return (data as TeamRow | null) ?? null;
    },

    async listTeamMembers(teamId) {
      const { data, error } = await admin
        .from('team_members')
        .select('team_id,user_id,role,status,joined_at')
        .eq('team_id', teamId);
      if (error) throw error;
      return (data ?? []) as TeamMemberRow[];
    },

    async getOffer(offerId) {
      const { data, error } = await admin
        .from('task_offers')
        .select(OFFER_COLUMNS)
        .eq('id', offerId)
        .maybeSingle();
      if (error) throw error;
      return (data as TaskOfferRow | null) ?? null;
    },

    async listOffers(teamId) {
      const { data, error } = await admin
        .from('task_offers')
        .select(OFFER_COLUMNS)
        .eq('team_id', teamId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as TaskOfferRow[];
    },

    async insertOffer(input) {
      const { data, error } = await admin
        .from('task_offers')
        .insert(input)
        .select(OFFER_COLUMNS)
        .single();
      if (error) throw error;
      return data as TaskOfferRow;
    },

    async updateOffer(input) {
      const patch: Record<string, unknown> = { status: input.to };
      if (input.resultingTaskId !== undefined) {
        patch.resulting_task_id = input.resultingTaskId;
      }
      if (input.resolved !== undefined) {
        patch.resolved_at = input.resolved ? new Date().toISOString() : null;
      }

      const { data, error } = await admin
        .from('task_offers')
        .update(patch)
        .eq('id', input.offerId)
        .eq('status', input.from)
        .select(OFFER_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      return (data as TaskOfferRow | null) ?? null;
    },

    async createTask(input) {
      const { data, error } = await admin
        .from('tasks')
        .insert({
          user_id: input.userId,
          text: input.text,
          notes: input.notes,
          estimate_mins: input.estimateMins,
          status: 'pending',
          // The tasks table accepts planned, came_up and starter. A task that
          // arrives from a teammate was not planned by the person doing it.
          source: 'came_up',
          created_via: input.createdVia,
        })
        .select('id')
        .single();
      if (error) throw error;
      return { id: (data as { id: string }).id };
    },

    async getUserIdentities(userIds) {
      if (userIds.length === 0) return [];
      return Promise.all(
        [...new Set(userIds)].map(async (userId) => {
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

    async recordActivity(input) {
      const { error } = await admin.from('team_activity').insert(input);
      if (error) throw error;
    },
  };
}
