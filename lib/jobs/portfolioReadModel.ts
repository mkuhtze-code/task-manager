import type { Task } from '@/lib/taskTypes';

export type JobPortfolioEvidence = {
  files: number;
  photos: number;
  observations: number;
  meetings: number;
  siteDays: number;
};

type JobMediaRecord = {
  job_id: string | null;
  media_type: string | null;
};

type MeetingRecord = {
  id: string;
  job_id: string | null;
};

type ObservationRecord = {
  meeting_id: string;
};

type SiteActivityRecord = {
  job_id: string | null;
  trip_day_id: string | null;
};

export type JobPortfolioReadModel = {
  tasksByJob: Record<string, Task[]>;
  evidenceByJob: Record<string, JobPortfolioEvidence>;
};

const EMPTY_EVIDENCE: JobPortfolioEvidence = {
  files: 0,
  photos: 0,
  observations: 0,
  meetings: 0,
  siteDays: 0,
};

/**
 * Build the Jobs portfolio's read model from canonical, owner-scoped query
 * results. This function derives relationships only; it never creates or
 * mutates domain records.
 */
export function buildJobPortfolioReadModel(input: {
  tasks: Task[];
  jobMedia: JobMediaRecord[];
  meetings: MeetingRecord[];
  observations: ObservationRecord[];
  activities: SiteActivityRecord[];
}): JobPortfolioReadModel {
  const tasksByJob: Record<string, Task[]> = {};

  for (const task of input.tasks) {
    if (!task.job_id) continue;
    (tasksByJob[task.job_id] ||= []).push(task);
  }

  const evidenceByJob: Record<string, JobPortfolioEvidence> = {};
  const ensureEvidence = (jobId: string): JobPortfolioEvidence => {
    return (evidenceByJob[jobId] ||= { ...EMPTY_EVIDENCE });
  };

  for (const media of input.jobMedia) {
    if (!media.job_id) continue;
    const evidence = ensureEvidence(media.job_id);
    if (media.media_type === 'photo') evidence.photos += 1;
    else evidence.files += 1;
  }

  const jobByMeetingId = new Map<string, string>();
  for (const meeting of input.meetings) {
    if (!meeting.id || !meeting.job_id) continue;
    jobByMeetingId.set(meeting.id, meeting.job_id);
    ensureEvidence(meeting.job_id).meetings += 1;
  }

  for (const observation of input.observations) {
    const jobId = jobByMeetingId.get(observation.meeting_id);
    if (jobId) ensureEvidence(jobId).observations += 1;
  }

  const siteDaysByJob = new Map<string, Set<string>>();
  for (const activity of input.activities) {
    if (!activity.job_id || !activity.trip_day_id) continue;
    const days = siteDaysByJob.get(activity.job_id) || new Set<string>();
    days.add(activity.trip_day_id);
    siteDaysByJob.set(activity.job_id, days);
  }

  for (const [jobId, days] of siteDaysByJob) {
    ensureEvidence(jobId).siteDays = days.size;
  }

  return { tasksByJob, evidenceByJob };
}
