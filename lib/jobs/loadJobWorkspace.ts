import { supabase } from '@/lib/supabaseClient';
import type { Job } from '@/lib/jobTypes';
import type { Meeting } from '@/lib/meetingTypes';
import type { Subtask, Task } from '@/lib/taskTypes';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import { durationSourceFrom, trainableActualMins } from '@/lib/thinking/durationQuality';
import type { SurfaceEvent } from '@/lib/thinking/types';
import type { EntityAliasMemory } from '@/lib/unifiedInput/resolve';

export type JobWorkspaceReadModel = {
  job: Job;
  jobs: Job[];
  tasks: Task[];
  meetings: Meeting[];
  subtasksByTask: Record<string, Subtask[]>;
  history: HistoricalTask[];
  surfaceEvents: SurfaceEvent[];
  entityAliases: EntityAliasMemory[];
  warnings: string[];
};

export type JobWorkspaceLoadResult =
  | ({ ok: true } & JobWorkspaceReadModel)
  | { ok: false; error: string };

/**
 * Load the canonical records that form one Job workspace.
 *
 * Job, sibling Job and task reads are required to identify the workspace.
 * Other related reads are supporting context: their failures are surfaced as
 * warnings rather than being silently represented as successful empty data.
 * Every user-owned table query is explicitly scoped to the authenticated user.
 */
export async function loadJobWorkspace(
  jobId: string,
  userId: string
): Promise<JobWorkspaceLoadResult> {
  try {
    const [
      jobResult,
      jobsResult,
      tasksResult,
      meetingsResult,
      historyResult,
      eventsResult,
      aliasesResult,
    ] = await Promise.all([
      supabase.from('jobs').select('*').eq('id', jobId).eq('user_id', userId).maybeSingle(),
      supabase.from('jobs').select('*').eq('user_id', userId).neq('id', jobId).order('created_at', { ascending: false }),
      supabase.from('tasks').select('*').eq('job_id', jobId).eq('user_id', userId).order('order_index', { ascending: true }),
      supabase.from('meetings').select('*').eq('job_id', jobId).eq('user_id', userId).order('start_time', { ascending: false }).limit(30),
      supabase.from('tasks').select('text, actual_mins, actual_source, location_text, lat, lng, job_id, created_at, completed_at').eq('user_id', userId).eq('status', 'done').not('actual_mins', 'is', null).order('completed_at', { ascending: false }).limit(500),
      supabase.from('surface_events').select('id, user_id, surface, active, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(200),
      supabase.from('entity_aliases').select('id, user_id, alias, entity_type, entity_id, source, active, created_at, updated_at').eq('user_id', userId),
    ]);

    if (jobResult.error || !jobResult.data) {
      return { ok: false, error: "This job couldn't load — it may have been removed" };
    }
    if (jobsResult.error || tasksResult.error) {
      return { ok: false, error: "This job couldn't load — tap to retry" };
    }

    const tasks = (tasksResult.data || []) as Task[];
    const subtasksByTask: Record<string, Subtask[]> = {};
    const warnings: string[] = [];

    if (tasks.length > 0) {
      const { data, error } = await supabase
        .from('subtasks')
        .select('*')
        .eq('user_id', userId)
        .in('task_id', tasks.map((task) => task.id))
        .order('order_index', { ascending: true });

      if (error) {
        warnings.push("Some task subtasks couldn't load");
      } else {
        for (const subtask of (data || []) as Subtask[]) {
          (subtasksByTask[subtask.task_id] ||= []).push(subtask);
        }
      }
    }

    let aliasesData: any[] | null = aliasesResult.data as any[] | null;
    let aliasesError = aliasesResult.error;
    if (aliasesError) {
      // Older live databases may not have the newer entity_aliases columns.
      // Retry with only the columns recognition needs so Job name memory
      // still works instead of failing the whole supporting read.
      const fallback = await supabase
        .from('entity_aliases')
        .select('alias, entity_type, entity_id')
        .eq('user_id', userId);
      if (fallback.error) {
        console.warn('[job-workspace] entity_aliases could not load', aliasesError.message, fallback.error.message);
      } else {
        aliasesData = fallback.data as any[] | null;
        aliasesError = null;
      }
    }

    if (meetingsResult.error) warnings.push("Linked meetings couldn't load");
    if (historyResult.error) warnings.push("Task history couldn't load; duration context may be incomplete");
    if (eventsResult.error) warnings.push("Recent activity context couldn't load");
    if (aliasesError) warnings.push("Saved Job name recognition couldn't load");

    const history: HistoricalTask[] = (historyResult.data || []).map((row: any) => ({
      text: row.text,
      actual_mins: trainableActualMins(row.actual_mins, row.actual_source) ?? 0,
      actual_source: durationSourceFrom(row.actual_source),
      location_text: row.location_text,
      lat: row.lat,
      lng: row.lng,
      job_id: row.job_id,
      created_at: row.created_at,
      completed_at: row.completed_at,
    }));

    const entityAliases: EntityAliasMemory[] = (aliasesData || [])
      .filter((row: any) => row.active !== false)
      .map((row: any) => ({
        alias: row.alias,
        entityType: row.entity_type,
        entityId: row.entity_id,
        active: row.active !== false,
      }));

    return {
      ok: true,
      job: jobResult.data as Job,
      jobs: [jobResult.data as Job, ...((jobsResult.data || []) as Job[])],
      tasks,
      meetings: (meetingsResult.data || []) as Meeting[],
      subtasksByTask,
      history,
      surfaceEvents: (eventsResult.data || []) as SurfaceEvent[],
      entityAliases,
      warnings,
    };
  } catch {
    return { ok: false, error: "This job couldn't load — tap to retry" };
  }
}
