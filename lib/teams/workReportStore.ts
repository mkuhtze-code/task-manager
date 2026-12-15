import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { TeamMemberRow, TeamRow } from './readModel';
import type { TeamUserIdentity } from './store';
import type { WorkAssignmentRow } from './workAssignments';
import type { WorkReportRow, WorkReportStore } from './workReports';

const REPORT_COLUMNS =
  'id,team_id,assignment_id,reporter_id,status,note,photo_path,created_at';

const ASSIGNMENT_COLUMNS =
  'id,team_id,created_by,target_user_id,kind,source_id,result_id,title,scheduled_date,starts_at,status,created_at';

const MEDIA_BUCKET = 'dokkit-media';

/**
 * Service-role store for team work reports. RLS is not the guard here: the
 * service checks the caller, the target and the team role before it writes.
 */
export function createSupabaseWorkReportStore(
  admin: SupabaseClient = supabaseAdmin
): WorkReportStore {
  return {
    async getAssignment(assignmentId) {
      const { data, error } = await admin
        .from('team_work_assignments')
        .select(ASSIGNMENT_COLUMNS)
        .eq('id', assignmentId)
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

    async insertReport(input) {
      const patch: Record<string, unknown> = {
        team_id: input.team_id,
        assignment_id: input.assignment_id,
        reporter_id: input.reporter_id,
        status: input.status,
        note: input.note,
        photo_path: input.photo_path,
      };
      if (input.id) patch.id = input.id;
      const { data, error } = await admin
        .from('team_work_reports')
        .insert(patch)
        .select(REPORT_COLUMNS)
        .single();
      if (error) throw error;
      return data as WorkReportRow;
    },

    async listReports(teamId) {
      const { data, error } = await admin
        .from('team_work_reports')
        .select(REPORT_COLUMNS)
        .eq('team_id', teamId)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as WorkReportRow[];
    },

    async markJobCopyDone(input) {
      const { error } = await admin
        .from('tasks')
        .update({ status: 'done' })
        .eq('job_id', input.jobId)
        .eq('user_id', input.userId)
        .neq('status', 'done');
      if (error) throw error;
    },

    async markMeetingCopyDone(input) {
      const { error } = await admin
        .from('meetings')
        .update({ status: 'completed' })
        .eq('id', input.meetingId)
        .eq('user_id', input.userId);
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
          const identity: TeamUserIdentity = {
            userId,
            email: data.user.email ?? null,
            displayName: rawName?.trim() || null,
          };
          return identity;
        })
      );
    },

    async signPhoto(path) {
      const { data, error } = await admin.storage
        .from(MEDIA_BUCKET)
        .createSignedUrl(path, 3600);
      if (error || !data?.signedUrl) return null;
      return data.signedUrl;
    },
  };
}
