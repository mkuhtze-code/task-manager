import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { TeamMemberRow, TeamRow } from './readModel';
import {
  DuplicateWorkAssignmentError,
  type TeamJobRow,
  type TeamMeetingRow,
  type WorkAssignmentRow,
  type WorkStore,
} from './workAssignments';

const ASSIGNMENT_COLUMNS =
  'id,team_id,created_by,target_user_id,kind,source_id,result_id,title,scheduled_date,starts_at,status,created_at';

const JOB_COLUMNS =
  'id,user_id,name,client,location_text,lat,lng,scheduled_date';

const MEETING_COLUMNS =
  'id,user_id,text,kind,status,duration_mins,start_time,location_text,lat,lng,notes';

/**
 * Service-role store for team work. RLS is not the guard here: the service
 * checks the caller, the team role and the source owner before it writes.
 */
export function createSupabaseWorkStore(
  admin: SupabaseClient = supabaseAdmin
): WorkStore {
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

    async getJob(jobId) {
      const { data, error } = await admin
        .from('jobs')
        .select(JOB_COLUMNS)
        .eq('id', jobId)
        .maybeSingle();
      if (error) throw error;
      return (data as TeamJobRow | null) ?? null;
    },

    async getMeeting(meetingId) {
      const { data, error } = await admin
        .from('meetings')
        .select(MEETING_COLUMNS)
        .eq('id', meetingId)
        .maybeSingle();
      if (error) throw error;
      return (data as TeamMeetingRow | null) ?? null;
    },

    async insertAssignment(input) {
      const { data, error } = await admin
        .from('team_work_assignments')
        .insert(input)
        .select(ASSIGNMENT_COLUMNS)
        .single();
      if (error) {
        // The partial unique index blocks a second open copy of one item for
        // one person, even when two requests arrive at the same time.
        if ((error as { code?: string }).code === '23505') {
          throw new DuplicateWorkAssignmentError();
        }
        throw error;
      }
      return data as WorkAssignmentRow;
    },

    async setAssignmentResult(input) {
      const { data, error } = await admin
        .from('team_work_assignments')
        .update({ result_id: input.resultId })
        .eq('id', input.assignmentId)
        .select(ASSIGNMENT_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      return (data as WorkAssignmentRow | null) ?? null;
    },

    async deleteAssignment(assignmentId) {
      const { error } = await admin
        .from('team_work_assignments')
        .delete()
        .eq('id', assignmentId);
      if (error) throw error;
    },

    async getAssignment(assignmentId) {
      const { data, error } = await admin
        .from('team_work_assignments')
        .select(ASSIGNMENT_COLUMNS)
        .eq('id', assignmentId)
        .maybeSingle();
      if (error) throw error;
      return (data as WorkAssignmentRow | null) ?? null;
    },

    async findOpenAssignment(input) {
      const { data, error } = await admin
        .from('team_work_assignments')
        .select(ASSIGNMENT_COLUMNS)
        .eq('team_id', input.teamId)
        .eq('kind', input.kind)
        .eq('source_id', input.sourceId)
        .eq('target_user_id', input.targetUserId)
        .eq('status', 'open')
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as WorkAssignmentRow | null) ?? null;
    },

    async cancelAssignment(input) {
      const { data, error } = await admin
        .from('team_work_assignments')
        .update({ status: 'cancelled' })
        .eq('id', input.assignmentId)
        .eq('status', input.from)
        .select(ASSIGNMENT_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      return (data as WorkAssignmentRow | null) ?? null;
    },

    async listAssignments(teamId) {
      const { data, error } = await admin
        .from('team_work_assignments')
        .select(ASSIGNMENT_COLUMNS)
        .eq('team_id', teamId)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as WorkAssignmentRow[];
    },

    async insertJobCopy(input) {
      const { data, error } = await admin
        .from('jobs')
        .insert({
          user_id: input.userId,
          name: input.name,
          client: input.client,
          location_text: input.locationText,
          lat: input.lat,
          lng: input.lng,
          scheduled_date: input.scheduledDate,
        })
        .select('id')
        .single();
      if (error) throw error;
      return { id: (data as { id: string }).id };
    },

    async listOpenJobTasks(jobId) {
      const { data, error } = await admin
        .from('tasks')
        .select('id,text,status,estimate_mins,order_index,info')
        .eq('job_id', jobId)
        .in('status', ['pending', 'active'])
        .order('order_index', { ascending: true });
      if (error) throw error;
      return (data ?? []) as {
        id: string;
        text: string;
        status: string;
        estimate_mins: number;
        order_index: number;
        info: string | null;
      }[];
    },

    async insertJobTasks(input) {
      if (input.tasks.length === 0) return { count: 0 };
      const { data, error } = await admin
        .from('tasks')
        .insert(
          input.tasks.map((task) => ({
            user_id: input.userId,
            job_id: input.jobId,
            text: task.text,
            status: 'pending',
            // The teammate did not plan this task; a manager gave it.
            source: 'came_up',
            created_via: 'team_job',
            estimate_mins: task.estimateMins,
            order_index: task.orderIndex,
            info: task.info,
          }))
        )
        .select('id');
      if (error) throw error;
      return { count: (data ?? []).length };
    },

    async deleteJobCopy(jobId) {
      const { error } = await admin.from('jobs').delete().eq('id', jobId);
      if (error) throw error;
    },

    async insertMeetingCopy(input) {
      const { data, error } = await admin
        .from('meetings')
        .insert({
          user_id: input.userId,
          text: input.text,
          kind: input.kind,
          status: 'scheduled',
          duration_mins: input.durationMins,
          start_time: input.startTime,
          source: 'team',
          location_text: input.locationText,
          lat: input.lat,
          lng: input.lng,
          notes: input.notes,
        })
        .select('id')
        .single();
      if (error) throw error;
      return { id: (data as { id: string }).id };
    },

    async listOwnJobs(userId) {
      const { data, error } = await admin
        .from('jobs')
        .select(JOB_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as TeamJobRow[];
    },

    async listOwnMeetings(userId) {
      const { data, error } = await admin
        .from('meetings')
        .select(MEETING_COLUMNS)
        .eq('user_id', userId)
        .neq('source', 'outlook')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as TeamMeetingRow[];
    },

    async countJobTasks(input) {
      const { data, error } = await admin
        .from('tasks')
        .select('status')
        .eq('job_id', input.jobId)
        .eq('user_id', input.userId);
      if (error) throw error;
      const rows = (data ?? []) as { status: string }[];
      return {
        total: rows.length,
        done: rows.filter((row) => row.status === 'done').length,
      };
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
