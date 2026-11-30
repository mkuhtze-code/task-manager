import { describe, expect, it } from 'vitest';
import type { Task } from '@/lib/taskTypes';
import { buildJobPortfolioReadModel } from '@/lib/jobs/portfolioReadModel';

function task(id: string, jobId: string | null): Task {
  return { id, job_id: jobId } as Task;
}

describe('buildJobPortfolioReadModel', () => {
  it('groups only tasks that have a Job relationship', () => {
    const model = buildJobPortfolioReadModel({
      tasks: [task('t1', 'job-a'), task('t2', 'job-a'), task('t3', null), task('t4', 'job-b')],
      jobMedia: [],
      meetings: [],
      observations: [],
      activities: [],
    });

    expect(model.tasksByJob).toEqual({
      'job-a': [task('t1', 'job-a'), task('t2', 'job-a')],
      'job-b': [task('t4', 'job-b')],
    });
  });

  it('aggregates direct files, photos, meeting observations and distinct site days', () => {
    const model = buildJobPortfolioReadModel({
      tasks: [],
      jobMedia: [
        { job_id: 'job-a', media_type: 'photo' },
        { job_id: 'job-a', media_type: 'file' },
        { job_id: 'job-a', media_type: 'audio' },
        { job_id: null, media_type: 'photo' },
      ],
      meetings: [
        { id: 'meeting-1', job_id: 'job-a' },
        { id: 'meeting-2', job_id: 'job-a' },
        { id: 'meeting-3', job_id: null },
      ],
      observations: [
        { meeting_id: 'meeting-1' },
        { meeting_id: 'meeting-1' },
        { meeting_id: 'meeting-2' },
        { meeting_id: 'unlinked-meeting' },
      ],
      activities: [
        { job_id: 'job-a', trip_day_id: 'day-1' },
        { job_id: 'job-a', trip_day_id: 'day-1' },
        { job_id: 'job-a', trip_day_id: 'day-2' },
        { job_id: 'job-a', trip_day_id: null },
        { job_id: null, trip_day_id: 'day-3' },
      ],
    });

    expect(model.evidenceByJob['job-a']).toEqual({
      files: 2,
      photos: 1,
      observations: 3,
      meetings: 2,
      siteDays: 2,
    });
    expect(model.evidenceByJob['job-b']).toBeUndefined();
  });

  it('does not create empty evidence rows for unrelated records', () => {
    const model = buildJobPortfolioReadModel({
      tasks: [],
      jobMedia: [{ job_id: null, media_type: 'photo' }],
      meetings: [{ id: 'meeting-1', job_id: null }],
      observations: [{ meeting_id: 'meeting-1' }],
      activities: [{ job_id: null, trip_day_id: 'day-1' }],
    });

    expect(model.evidenceByJob).toEqual({});
  });
});
