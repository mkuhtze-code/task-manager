'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { supabase } from '@/lib/supabaseClient';
import { buildJobPortfolioReadModel } from '@/lib/jobs/portfolioReadModel';

import type { Job } from '@/lib/jobTypes';
import type { Task } from '@/lib/taskTypes';

import {
  isJobDone,
  jobNextTask,
  sortJobsForOverview,
} from '@/lib/jobUtils';

import { NewJobSheet } from '@/components/JobSheets';
import type { JobEvidenceSummary } from '@/components/DesktopJobCard';

import { useEntitlements } from '@/hooks/useEntitlements';
import { useProRedirect } from '@/hooks/useProRedirect';
import { localDateStr } from '@/lib/timeFormat';
import SurfaceDatePicker from '@/components/SurfaceDatePicker';
import { ExperienceFilterBar } from '@/components/ExperienceFilterBar';
import { useSurfaceReturnState } from '@/hooks/useSurfaceReturnState';
import { registerDesktopPrimaryAction } from '@/lib/captureOpen';
import { JobsInstrument } from '@/components/jobs/JobsInstrument';
import JobsDriveRegister from '@/components/jobs/JobsDriveRegister';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useSurfaceTransitionAssessment } from '@/hooks/useSurfaceTransitionAssessment';
import SurfaceTransitionPanel from '@/components/transitions/SurfaceTransitionPanel';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { DesktopWorkspaceSlot } from '@/components/DesktopWorkspace';
import './jobs.css';

type JobsListFilter = 'open' | 'done' | 'all';

type EvidenceCounts = Record<string, JobEvidenceSummary>;

const EMPTY_EVIDENCE: JobEvidenceSummary = {
  files: 0,
  photos: 0,
  observations: 0,
  meetings: 0,
  siteDays: 0,
};

export default function JobsHome() {
  const router = useRouter();
  const { isDesktop } = useSurfaceMode();

  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [tasksByJob, setTasksByJob] = useState<Record<string, Task[]>>({});
  const [evidenceByJob, setEvidenceByJob] = useState<EvidenceCounts>({});
  const [driveByJob, setDriveByJob] = useState<Record<string, string>>({});

  const [newJobOpen, setNewJobOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [listFilter, setListFilter] =
    useState<JobsListFilter>('open');

  const [search, setSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useSurfaceReturnState(
    session?.user?.id ? `dokkit.surface-return.${session.user.id}.jobs.v1` : null,
    { listFilter, search, selectedDate },
    (saved) => {
      if (!saved || typeof saved !== 'object') return;
      if (saved.listFilter === 'open' || saved.listFilter === 'done' || saved.listFilter === 'all') {
        setListFilter(saved.listFilter);
      }
      if (typeof saved.search === 'string') setSearch(saved.search);
      if (
        saved.selectedDate === null ||
        (typeof saved.selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.selectedDate))
      ) {
        setSelectedDate(saved.selectedDate);
      }
    },
    !loading,
  );

  const {
    entitlements,
    loading: entLoading,
  } = useEntitlements(session?.user?.id);

  const canJobs = entitlements.canUseJobs;

  useEffect(() => {
    if (!canJobs) return;
    return registerDesktopPrimaryAction('New job', () => setNewJobOpen(true));
  }, [canJobs]);

  useProRedirect(
    !entLoading && Boolean(session),
    canJobs,
    'jobs'
  );


  useEffect(() => {
    const {
      data: listener,
    } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);

        if (!nextSession) {
          setLoading(false);
        }
      }
    );

    supabase.auth
      .getSession()
      .then(({ data }) => {
        setSession(data.session);
      });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session) {
      void load();
    }
  }, [session]);

  async function load() {
    setLoading(true);
    setError(null);

    const userId = session.user.id;

    const [
      jobsResult,
      tasksResult,
      jobMediaResult,
      meetingsResult,
      observationsResult,
      activitiesResult,
      jobDriveLinksResult,
    ] = await Promise.all([
      supabase
        .from('jobs')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),

      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', userId)
        .not('job_id', 'is', null)
        .order('order_index', { ascending: true }),

      supabase
        .from('job_media')
        .select('id, job_id, media_type')
        .eq('user_id', userId),

      supabase
        .from('meetings')
        .select('id, job_id')
        .eq('user_id', userId)
        .not('job_id', 'is', null),

      /*
       * Observations are joined to Jobs through meetings.
       * We fetch the meeting relationship first, then count observations
       * after the meeting list is known.
       */
      supabase
        .from('meeting_observations')
        .select('id, meeting_id')
        .eq('user_id', userId),

      supabase
        .from('activities')
        .select('id, job_id, trip_day_id')
        .eq('user_id', userId)
        .not('job_id', 'is', null),

      supabase
        .from('job_drive_links')
        .select('job_id, folder_name')
        .eq('user_id', userId),
    ]);

    if (jobsResult.error) {
      console.error(jobsResult.error);
      setError("Jobs couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    if (tasksResult.error) {
      console.error(tasksResult.error);
      setError("Jobs couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    if (jobMediaResult.error) {
      console.error(jobMediaResult.error);
      setError("Job evidence couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    if (meetingsResult.error) {
      console.error(meetingsResult.error);
      setError("Job activity couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    if (observationsResult.error) {
      console.error(observationsResult.error);
      setError("Job observations couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    if (activitiesResult.error) {
      console.error(activitiesResult.error);
      setError("Job site days couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    // Drive links are supplementary: a Drive read must not block the register.
    if (jobDriveLinksResult.error) {
      console.error(jobDriveLinksResult.error);
    }

    const jobsList = (jobsResult.data || []) as Job[];
    const tasks = (tasksResult.data || []) as Task[];

    const { tasksByJob: byJob, evidenceByJob: counts } = buildJobPortfolioReadModel({
      tasks,
      jobMedia: jobMediaResult.data || [],
      meetings: meetingsResult.data || [],
      observations: observationsResult.data || [],
      activities: activitiesResult.data || [],
    });

    // First link wins: a Job linked through two accounts keeps a stable chip.
    const driveFolders: Record<string, string> = {};
    for (const link of (jobDriveLinksResult.data || []) as { job_id: string; folder_name: string }[]) {
      if (!driveFolders[link.job_id]) driveFolders[link.job_id] = link.folder_name;
    }
    setDriveByJob(driveFolders);
    setJobs(jobsList);
    setTasksByJob(byJob);
    setEvidenceByJob(counts);
    setLoading(false);
  }

  async function createJob(
    name: string,
    client: string,
    locationText: string,
    lat: number | null,
    lng: number | null,
    scheduledDate: string | null
  ) {
    if (!canJobs) return;

    setSaving(true);
    setError(null);

    const userId = session.user.id;

    const {
      data,
      error: err,
    } = await supabase
      .from('jobs')
      .insert({
        user_id: userId,
        name,
        client: client || null,
        location_text: locationText || null,
        lat,
        lng,
        scheduled_date: scheduledDate,
      })
      .select('id')
      .single();

    setSaving(false);

    if (err) {
      console.error(err);
      setError("Couldn't create the job");
      return;
    }

    setNewJobOpen(false);

    router.push(`/jobs/${data.id}`);
  }

  const todayStr = localDateStr(new Date());
  const transitionDay = selectedDate;
  const transitionContext = useSurfaceTransitionAssessment(transitionDay, Boolean(session?.user?.id) && !loading && canJobs);

  const sorted = useMemo(
    () => sortJobsForOverview(jobs, tasksByJob),
    [jobs, tasksByJob]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    return sorted.filter((job) => {
      const tasks = tasksByJob[job.id] || [];
      const done = isJobDone(tasks);

      if (
        selectedDate &&
        job.scheduled_date !== selectedDate && !tasks.some((task) =>
          task.surface_date === selectedDate ||
          (task.due_date === selectedDate && (!task.surface_date || task.surface_date <= selectedDate)) ||
          (selectedDate === todayStr && task.due_today)
        )
      ) {
        return false;
      }

      if (listFilter === 'open' && done) {
        return false;
      }

      if (listFilter === 'done' && !done) {
        return false;
      }

      if (!query) {
        return true;
      }

      const evidence = evidenceByJob[job.id] || EMPTY_EVIDENCE;

      const searchable = [
        job.name,
        job.client,
        job.location_text,
        ...tasks.map((task) => task.text),
        evidence.files > 0 ? 'files' : '',
        evidence.photos > 0 ? 'photos' : '',
        evidence.observations > 0 ? 'observations' : '',
        evidence.meetings > 0 ? 'meetings' : '',
        evidence.siteDays > 0 ? 'site days' : '',
        driveByJob[job.id] ? 'drive ' + driveByJob[job.id] : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return searchable.includes(query);
    });
  }, [
    sorted,
    tasksByJob,
    listFilter,
    search,
    evidenceByJob,
    driveByJob,
    selectedDate,
    todayStr,
  ]);

  const openCount = sorted.filter(
    (job) => !isJobDone(tasksByJob[job.id] || [])
  ).length;

  const doneCount = sorted.length - openCount;

  const todayKey = localDateStr(new Date());
  let activeTodayCount = 0;
  let unstartedCount = 0;
  let spotlightJobName: string | null = null;
  for (const job of sorted) {
    const jobTasks = tasksByJob[job.id] || [];
    if (isJobDone(jobTasks)) continue;
    const openTasks = jobTasks.filter((t) => t.status !== 'done');
    const onToday = openTasks.some(
      (t) =>
        t.due_today ||
        (t.surface_date != null && String(t.surface_date).slice(0, 10) === todayKey)
    );
    if (onToday) {
      activeTodayCount += 1;
      if (!spotlightJobName) spotlightJobName = job.name;
    }
    if (openTasks.length === 0) {
      unstartedCount += 1;
    }
  }

  const openJobsInView = filtered.filter((job) => !isJobDone(tasksByJob[job.id] || []));
  const completedJobsInView = filtered.filter((job) => isJobDone(tasksByJob[job.id] || []));

  function renderJobCard(job: Job) {
    const tasks = tasksByJob[job.id] || [];
    const done = isJobDone(tasks);
    const openTasks = tasks.filter((task) => task.status !== 'done');
    const completedTasks = tasks.length - openTasks.length;
    const onToday = openTasks.filter((task) =>
      task.due_today ||
      task.surface_date === todayStr ||
      (task.due_date === todayStr && (!task.surface_date || task.surface_date <= todayStr))
    ).length;
    const nextTask = jobNextTask(tasks, todayStr);
    const evidence = evidenceByJob[job.id] || EMPTY_EVIDENCE;
    const driveFolder = driveByJob[job.id] || null;
    const evidenceItems = [
      evidence.photos ? { label: 'Photos', count: evidence.photos } : null,
      evidence.files ? { label: 'Files', count: evidence.files } : null,
      evidence.observations ? { label: 'Notes', count: evidence.observations } : null,
      evidence.meetings ? { label: 'Meetings', count: evidence.meetings } : null,
      evidence.siteDays ? { label: 'Site days', count: evidence.siteDays } : null,
    ].filter((item): item is { label: string; count: number } => item !== null);
    const progress = tasks.length ? Math.round((completedTasks / tasks.length) * 100) : 0;
    const status = done ? 'Complete' : tasks.length === 0 ? 'Ready to start' : 'In progress';
    const scheduledLabel = job.scheduled_date
      ? new Date(job.scheduled_date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
      : null;
    const context = [job.client, job.location_text].filter(Boolean).join(' · ');

    return (
      <Link
        key={job.id}
        href={'/jobs/' + job.id}
        className="jobs-card"
        data-testid="jobs-card"
        data-state={done ? 'complete' : tasks.length === 0 ? 'unstarted' : 'active'}
        aria-label={job.name + ', ' + status + ', ' + openTasks.length + ' open tasks'}
      >
        <span className="jobs-card__topline">
          <span className={'jobs-card__status' + (done ? ' is-complete' : onToday ? ' is-today' : '')}>
            <span aria-hidden="true" />
            {onToday && !done ? (onToday === 1 ? '1 action today' : onToday + ' actions today') : status}
          </span>
          {scheduledLabel ? <span className="jobs-card__scheduled">SCHEDULED · {scheduledLabel}</span> : null}
        </span>
        <span className="jobs-card__identity">
          <strong>{job.name}</strong>
          {context ? <span>{context}</span> : <span className="jobs-card__context-empty">Job workspace</span>}
        </span>
        <span className="jobs-card__next">
          <span className="jobs-card__next-label">{done ? 'WORK CLOSED' : nextTask ? 'NEXT ACTION' : 'WORK TO DEFINE'}</span>
          <strong>{done ? 'All tasks complete' : nextTask ? nextTask.text : 'Add the first task to this job'}</strong>
          {!done && nextTask?.location_text ? <small>{nextTask.location_text}</small> : null}
        </span>
        <span className="jobs-card__progress">
          <span className="jobs-card__progress-track" aria-hidden="true">
            <span style={{ width: progress + '%' }} />
          </span>
          <span className="jobs-card__progress-copy">{completedTasks} of {tasks.length} tasks complete</span>
        </span>
        <span className="jobs-card__footer">
          <span className="jobs-card__task-counts">
            <strong>{openTasks.length}</strong><small>OPEN</small>
            {onToday > 0 ? <><i aria-hidden="true" /><strong>{onToday}</strong><small>TODAY</small></> : null}
          </span>
          {evidenceItems.length || driveFolder ? (
            <span
              className={'jobs-card__evidence' + (driveFolder ? ' jobs-card__evidence--drive' : '')}
              aria-label={'Connected evidence: ' + evidenceItems.map((item) => item.count + ' ' + item.label.toLowerCase()).concat(driveFolder ? ['Drive folder ' + driveFolder] : []).join(', ')}
            >
              {evidenceItems.slice(0, driveFolder ? 2 : 3).map((item) => <span key={item.label}><strong>{item.count}</strong> {item.label}</span>)}
              {driveFolder ? <span className="jobs-card__drive" title={'Google Drive folder: ' + driveFolder}><strong>Drive</strong> linked</span> : null}
              {evidenceItems.length > (driveFolder ? 2 : 3) ? <span>+{evidenceItems.length - (driveFolder ? 2 : 3)}</span> : null}
            </span>
          ) : <span className="jobs-card__evidence jobs-card__evidence--empty">No linked evidence yet</span>}
          <span className="jobs-card__open" aria-hidden="true">↗</span>
        </span>
      </Link>
    );
  }

  function renderJobGroup(title: string, groupJobs: Job[]) {
    if (groupJobs.length === 0) return null;
    return (
      <section className="jobs-stage" aria-label={title + ' jobs'}>
        <header className="jobs-stage__heading">
          <div><span>{title === 'Open work' ? 'CURRENT REGISTER' : 'CLOSED REGISTER'}</span><h2>{title}</h2></div>
          <strong>{String(groupJobs.length).padStart(2, '0')} <small>{groupJobs.length === 1 ? 'JOB' : 'JOBS'}</small></strong>
        </header>
        <div className="jobs-card-grid">
          {groupJobs.map(renderJobCard)}
        </div>
      </section>
    );
  }

  return (
    <div className="app-shell jobs-shell" data-surface-root="jobs">
      {isDesktop ? (
        <>
          <DesktopWorkspaceSlot region="navigator">
            <div className="desk-jobs-register">
              <div className="desk-jobs-register__heading">
                <span>JOBS</span>
                <strong>Portfolio register</strong>
                <small>{filtered.length} of {sorted.length} jobs</small>
              </div>
              <label className="desk-jobs-register__search">
                <span>Find work</span>
                <input type="search" aria-label="Search jobs, tasks and evidence" placeholder="Job, client, location…" value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              <div className="desk-jobs-register__filters" role="group" aria-label="Filter jobs">
                {([
                  ['open', 'Open', openCount],
                  ['done', 'Done', doneCount],
                  ['all', 'All', sorted.length],
                ] as const).map(([key, label, count]) => (
                  <button key={key} type="button" className={listFilter === key ? 'is-active' : ''} aria-pressed={listFilter === key} onClick={() => setListFilter(key)}>
                    <span>{label}</span><strong>{count}</strong>
                  </button>
                ))}
              </div>
              <div className="desk-jobs-register__date">
                <SurfaceDatePicker selectedDate={selectedDate} onChange={setSelectedDate} label="Filter jobs by date" />
                {selectedDate ? <button type="button" onClick={() => setSelectedDate(null)}>Clear date</button> : null}
              </div>
              <nav className="desk-jobs-register__list" aria-label="Job register">
                {filtered.map((job) => {
                  const jobTasks = tasksByJob[job.id] || [];
                  const openTasks = jobTasks.filter((task) => task.status !== 'done');
                  const done = isJobDone(jobTasks);
                  return (
                    <Link key={job.id} href={'/jobs/' + job.id} className="desk-jobs-register__item">
                      <span className="desk-jobs-register__status" data-state={done ? 'done' : 'open'} />
                      <span className="desk-jobs-register__item-copy">
                        <strong>{job.name}</strong>
                        <small>{job.client || job.location_text || (done ? 'Completed' : 'No client set')}</small>
                      </span>
                      {driveByJob[job.id] ? (
                        <span className="desk-jobs-register__drive" title={'Google Drive folder: ' + driveByJob[job.id]}>Drive</span>
                      ) : null}
                      <span className="desk-jobs-register__count">{openTasks.length}</span>
                    </Link>
                  );
                })}
                {!filtered.length ? <p className="desk-jobs-register__empty">No matching Jobs</p> : null}
              </nav>
            </div>
          </DesktopWorkspaceSlot>
          <DesktopWorkspaceSlot region="inspector">
            <div className="desk-jobs-overview">
              <div className="desk-jobs-overview__heading">
                <span>PORTFOLIO</span>
                <strong>Work at a glance</strong>
              </div>
              <div className="desk-jobs-overview__metrics">
                <div><strong>{openCount}</strong><span>Open Jobs</span></div>
                <div><strong>{activeTodayCount}</strong><span>Active today</span></div>
                <div><strong>{doneCount}</strong><span>Completed</span></div>
                <div><strong>{unstartedCount}</strong><span>Not started</span></div>
              </div>
              <section className="desk-jobs-overview__section">
                <h2>Current focus</h2>
                <p>{spotlightJobName ? spotlightJobName + ' has work scheduled today.' : 'No Job has work scheduled today.'}</p>
              </section>
              <section className="desk-jobs-overview__section">
                <h2>Drive configuration</h2>
                <p>Live Drive folders beside the Dokkit register. Creating a Job from a folder keeps both records canonical.</p>
                <Link href="/connections#prefs-drive">Open Jobs &amp; Drive settings</Link>
                <JobsDriveRegister />
              </section>
              {selectedDate ? (
                <section className="desk-jobs-overview__section">
                  <h2>Commitment transitions</h2>
                  <SurfaceTransitionPanel assessment={transitionContext.assessment} loading={transitionContext.loading} error={transitionContext.error} day={transitionDay} surface="jobs" />
                </section>
              ) : (
                <p className="desk-jobs-overview__hint">Choose a date in the register to inspect commitment transitions.</p>
              )}
            </div>
          </DesktopWorkspaceSlot>
        </>
      ) : null}
      <JobsInstrument activeTodayCount={activeTodayCount} openCount={openCount} unstartedCount={unstartedCount} doneCount={doneCount} spotlightJobName={spotlightJobName} canCreate={canJobs} loading={loading || entLoading} onCreate={() => setNewJobOpen(true)} />

      {error && (
        <button
          type="button"
          className="recalc-error ins-surface-state ins-surface-state--error ins-surface-state--retry"
          onClick={() => void load()}
          disabled={loading}
          aria-live="assertive"
          data-state-action="retry"
        >
          {error}
        </button>
      )}

      {!isDesktop && !loading && !entLoading && (
        <div className="surface-controls surface-controls--instrument jobs-controls" data-surface-controls="jobs">
          <ExperienceFilterBar
            ariaLabel="Job filters"
            value={listFilter}
            onChange={setListFilter}
            className="jobs-filter-row job-list-filter-sticky"
            options={[
              { key: 'open', label: 'Open', count: openCount },
              { key: 'done', label: 'Done', count: doneCount },
              { key: 'all', label: 'All', count: sorted.length },
            ]}
          />
          <div className="jobs-controls__utility">
            <SurfaceDatePicker selectedDate={selectedDate} onChange={setSelectedDate} label="Choose date to filter jobs" />
            <input className="surface-search" type="search" aria-label="Search jobs, tasks and evidence" placeholder="Search work, tasks or evidence" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </div>
      )}

      {loading || entLoading ? (
        <InstrumentLoadingState label="Loading jobs" />
      ) : error && sorted.length === 0 ? null : sorted.length === 0 ? (
        <div className="empty-state ins-surface-state ins-surface-state--empty"><span className="ins-surface-state__mark" aria-hidden="true" /><div className="empty-state-title">No jobs yet.
          </div>

          <div className="empty-state-sub">
            Create a job to keep its work together.
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state ins-surface-state ins-surface-state--filtered"><span className="ins-surface-state__mark" aria-hidden="true" /><div className="empty-state-title">Nothing in this list.
          </div>

          <div className="empty-state-sub">
            Try another filter or search.
          </div>
        </div>
      ) : (
        <div className="jobs-workspace">
          {listFilter === 'all' ? (
            <>
              {renderJobGroup('Open work', openJobsInView)}
              {renderJobGroup('Completed', completedJobsInView)}
            </>
          ) : (
            renderJobGroup(listFilter === 'done' ? 'Completed' : 'Open work', filtered)
          )}
        </div>
      )}

      {!isDesktop && !loading && !entLoading ? <JobsDriveRegister /> : null}

      {!isDesktop && !loading && !entLoading ? <SurfaceTransitionPanel assessment={transitionContext.assessment} loading={transitionContext.loading} error={transitionContext.error} day={transitionDay} surface="jobs" /> : null}

      {newJobOpen && (
        <NewJobSheet
          saving={saving}
          onClose={() => setNewJobOpen(false)}
          onCreate={createJob}
        />
      )}


    </div>
  );
}
