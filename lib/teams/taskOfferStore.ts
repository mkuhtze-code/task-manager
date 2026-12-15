import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { TeamMemberRow, TeamRow } from './readModel';
import type { TaskOfferRow, TaskOfferStore, TaskOwnershipRow } from './taskOffers';

const OFFER_COLUMNS =
  'id,team_id,created_by,target_user_id,title,notes,suggested_mins,status,resulting_task_id,source_task_id,created_at,resolved_at';

const TASK_OWNER_COLUMNS =
  'id,user_id,status,team_offer_id,team_offer_acknowledged_at';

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
        .insert({
          team_id: input.team_id,
          created_by: input.created_by,
          target_user_id: input.target_user_id,
          title: input.title,
          notes: input.notes,
          suggested_mins: input.suggested_mins,
          source_task_id: input.source_task_id ?? null,
          resulting_task_id: input.resulting_task_id ?? null,
        })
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

    async getTask(taskId) {
      const { data, error } = await admin
        .from('tasks')
        .select(TASK_OWNER_COLUMNS)
        .eq('id', taskId)
        .maybeSingle();
      if (error) throw error;
      return (data as TaskOwnershipRow | null) ?? null;
    },

    async createTask(input) {
      const { data, error } = await admin
        .from('tasks')
        .insert({
          user_id: input.userId,
          text: input.text,
          info: input.info ?? '',
          estimate_mins: input.estimateMins,
          status: 'pending',
          // The tasks table accepts planned, came_up and starter. A task that
          // arrives from a teammate was not planned by the person doing it.
          source: 'came_up',
          created_via: input.createdVia,
          team_offer_id: input.offerId,
          team_offer_acknowledged_at: input.acknowledgedAt ?? null,
        })
        .select('id')
        .single();
      if (error) throw error;
      return { id: (data as { id: string }).id };
    },

    async moveTask(input) {
      const { data, error } = await admin
        .from('tasks')
        .update({
          user_id: input.toUserId,
          team_offer_id: input.offerId,
          team_offer_acknowledged_at: null,
          status: 'pending',
          started_at: null,
        })
        .eq('id', input.taskId)
        .eq('user_id', input.fromUserId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;

      const { error: subtaskError } = await admin
        .from('subtasks')
        .update({ user_id: input.toUserId })
        .eq('task_id', input.taskId)
        .eq('user_id', input.fromUserId);
      if (subtaskError) {
        await admin
          .from('tasks')
          .update({ user_id: input.fromUserId, team_offer_id: null })
          .eq('id', input.taskId);
        throw subtaskError;
      }
      return { id: (data as { id: string }).id };
    },

    async acknowledgeTask(input) {
      const { data, error } = await admin
        .from('tasks')
        .update({ team_offer_acknowledged_at: input.acknowledgedAt })
        .eq('id', input.taskId)
        .eq('user_id', input.userId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      return (data as { id: string } | null) ?? null;
    },

    async restoreTask(input) {
      const { error } = await admin
        .from('tasks')
        .update({
          user_id: input.ownerId,
          team_offer_id: null,
          team_offer_acknowledged_at: null,
          status: 'pending',
          started_at: null,
        })
        .eq('id', input.taskId)
        .eq('user_id', input.userId);
      if (error) throw error;

      const { error: subtaskError } = await admin
        .from('subtasks')
        .update({ user_id: input.ownerId })
        .eq('task_id', input.taskId)
        .eq('user_id', input.userId);
      if (subtaskError) throw subtaskError;
    },

    async deleteTask(taskId) {
      const { error } = await admin.from('tasks').delete().eq('id', taskId);
      if (error) throw error;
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
