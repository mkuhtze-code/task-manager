'use client';

import ObjectRow from '@/components/instrument/ObjectRow';
import type { Job } from '@/lib/jobTypes';
import type { Task } from '@/lib/taskTypes';
import { isJobDone } from '@/lib/jobUtils';
import type { JobEvidenceSummary } from '@/components/DesktopJobCard';

type JobsWorkFieldProps = {
  jobs: Job[];
  tasksByJob: Record<string, Task[]>;
  evidenceByJob: Record<string, JobEvidenceSummary>;
  todayStr: string;
};

const EMPTY_EVIDENCE: JobEvidenceSummary = {
  files: 0,
  photos: 0,
  observations: 0,
  meetings: 0,
  siteDays: 0,
};

function isConnectedToToday(job: Job, tasks: Task[], todayStr: string) {
  return job.scheduled_date === todayStr || tasks.some((task) =>
    task.due_today ||
    task.surface_date === todayStr ||
    (task.due_date === todayStr && (!task.surface_date || task.surface_date <= todayStr))
  );
}

function JobFieldSection({
  title,
  note,
  jobs,
  tasksByJob,
  evidenceByJob,
  todayStr,
}: JobsWorkFieldProps & { title: string; note: string }) {
  if (jobs.length === 0) return null;

  return (
    <section className="jobs-work-field__section" aria-label={title}>
      <header className="jobs-work-field__section-heading">
        <div>
          <p className="jobs-work-field__section-kicker">{note}</p>
          <h2>{title}</h2>
        </div>
        <span className="jobs-work-field__section-count" aria-label={jobs.length + ' jobs'}>
          {String(jobs.length).padStart(2, '0')}
        </span>
      </header>
      <div className="jobs-work-field__objects">
        {jobs.map((job) => {
          const tasks = tasksByJob[job.id] || [];
          const done = isJobDone(tasks);
          const openTasks = tasks.filter((task) => task.status !== 'done');
          const nextTask = openTasks[0] || null;
          const evidence = evidenceByJob[job.id] || EMPTY_EVIDENCE;
          const todayTasks = tasks.filter((task) =>
            task.surface_date === todayStr || task.due_today
          ).length;
          const context = [
            job.client,
            job.location_text,
            !done && nextTask ? 'Next · ' + nextTask.text : null,
          ].filter(Boolean).join(' · ') || null;
          const links = [
            evidence.meetings > 0 ? evidence.meetings + (evidence.meetings === 1 ? ' meeting' : ' meetings') : null,
            evidence.siteDays > 0 ? evidence.siteDays + (evidence.siteDays === 1 ? ' site day' : ' site days') : null,
            evidence.files + evidence.photos > 0 ? (evidence.files + evidence.photos) + ' files / photos' : null,
          ].filter(Boolean).join(' · ');

          return (
            <div className="jobs-work-field__object" key={job.id} data-work-state={done ? 'complete' : isConnectedToToday(job, tasks, todayStr) ? 'today' : 'open'}>
              <ObjectRow
                href={'/jobs/' + job.id}
                ariaLabel={job.name + ', ' + (done ? 'complete' : openTasks.length + ' open tasks')}
                className="job-row jobs-work-field__row"
                objectType="job"
                entityId={job.id}
                state={done ? 'complete' : isConnectedToToday(job, tasks, todayStr) ? 'active' : 'open'}
                identity={job.name}
                glance={
                  <span data-experience-part="state" data-object-state-label>
                    {done ? 'Closed' : openTasks.length + ' open'}
                    {!done && todayTasks > 0 ? ' / ' + todayTasks + ' today' : ''}
                  </span>
                }
                context={context}
                trailing={links ? (
                  <span className="jobs-work-field__connections" data-experience-part="evidence" title={links} aria-label={'Connected context: ' + links}>
                    {links}
                  </span>
                ) : null}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function JobsWorkField(props: JobsWorkFieldProps) {
  const { jobs, tasksByJob, evidenceByJob, todayStr } = props;
  const complete = jobs.filter((job) => isJobDone(tasksByJob[job.id] || []));
  const open = jobs.filter((job) => !isJobDone(tasksByJob[job.id] || []));
  const today = open.filter((job) => isConnectedToToday(job, tasksByJob[job.id] || [], todayStr));
  const continuing = open.filter((job) => !isConnectedToToday(job, tasksByJob[job.id] || [], todayStr));

  return (
    <div className="jobs-work-field" data-testid="jobs-work-field">
      <JobFieldSection
        {...props}
        title="On the day"
        note="TIME-CONNECTED WORK"
        jobs={today}
        tasksByJob={tasksByJob}
        evidenceByJob={evidenceByJob}
        todayStr={todayStr}
      />
      <JobFieldSection
        {...props}
        title="Continuing"
        note="OPEN WORK"
        jobs={continuing}
        tasksByJob={tasksByJob}
        evidenceByJob={evidenceByJob}
        todayStr={todayStr}
      />
      <JobFieldSection
        {...props}
        title="Closed out"
        note="COMPLETED WORK"
        jobs={complete}
        tasksByJob={tasksByJob}
        evidenceByJob={evidenceByJob}
        todayStr={todayStr}
      />
    </div>
  );
}
