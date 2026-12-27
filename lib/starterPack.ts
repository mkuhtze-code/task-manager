/**
 * Disposable starter content after onboarding.
 *
 * Examples only — never train duration memory or prediction_log.
 * Marked source = 'starter'. User can clear in one action.
 */

import type { OnboardingAnswers, Trade } from '@/lib/onboardingTypes';
import { TRADE_LABELS } from '@/lib/onboardingAnswers';
import type { UserProfile } from '@/lib/userProfile';
import { localDateStr } from '@/lib/timeFormat';

export const STARTER_SOURCE = 'starter' as const;
export const STARTER_JOB_NAME_PREFIX = 'Example · ';

export type StarterTaskSpec = {
  text: string;
  estimateMins: number;
  /** Attach to the starter job when one is created. */
  onJob?: boolean;
};

export type StarterPackSpec = {
  /** Optional single example job (trades / client work). */
  jobName?: string;
  jobClient?: string | null;
  tasks: StarterTaskSpec[];
  /** Quiet line under empty/first session — not a tour. */
  welcomeLine: string;
};

/**
 * A real trade day for each trade choice. Short, plain and easy to edit or
 * delete on Today. Never generic demo tasks.
 */
export const TRADE_TASK_SAMPLES: Record<Trade, StarterTaskSpec[]> = {
  roofing: [
    { text: 'Order 6 sheets', estimateMins: 15 },
    { text: 'Follow up quote for Julian', estimateMins: 15 },
    { text: 'Measure at 29 Maritime', estimateMins: 45 },
  ],
  building: [
    { text: 'Order timber for the deck', estimateMins: 20 },
    { text: 'Check plans for 14 Elm', estimateMins: 30 },
    { text: 'Book the building inspection', estimateMins: 15 },
    { text: 'Follow up quote for Marcus', estimateMins: 15 },
  ],
  plumbing: [
    { text: 'Order 2 flexi hoses', estimateMins: 15 },
    { text: 'Call Sarah about the leak at 14 Elm', estimateMins: 20 },
    { text: 'Measure at 29 Maritime', estimateMins: 30 },
    { text: 'Invoice Friday job', estimateMins: 15 },
  ],
  electrical: [
    { text: 'Order 20m cable', estimateMins: 15 },
    { text: 'Call the builder about the switchboard', estimateMins: 20 },
    { text: 'Check plans for 8 Rata', estimateMins: 30 },
  ],
  landscaping: [
    { text: 'Order 2m3 bark', estimateMins: 20 },
    { text: 'Follow up quote for Taylor garden', estimateMins: 15 },
    { text: 'Check weather for Thursday', estimateMins: 10 },
  ],
  painting: [
    { text: 'Order 10L low sheen', estimateMins: 15 },
    { text: 'Measure at 29 Maritime', estimateMins: 30 },
    { text: 'Follow up quote for Julian', estimateMins: 15 },
  ],
  other: [
    { text: 'Order materials', estimateMins: 20 },
    { text: 'Follow up quote for Julian', estimateMins: 15 },
    { text: 'Measure at 29 Maritime', estimateMins: 45 },
  ],
};

/** Fresh copy of the sample tasks for a trade. */
export function buildTradeStarterTasks(trade?: Trade | null): StarterTaskSpec[] {
  const key: Trade = trade && TRADE_TASK_SAMPLES[trade] ? trade : 'other';
  return TRADE_TASK_SAMPLES[key].map((task) => ({ ...task }));
}

/** Role-matched examples. Short. Deletable. */
export function buildStarterPackSpec(
  answers: OnboardingAnswers,
  profile: UserProfile
): StarterPackSpec {
  const role = answers.role;
  const work = answers.workType;
  const pressures = answers.studentPressures ?? [];
  const help = answers.helpWith ?? [];
  const eaters = answers.dayEaters ?? [];

  if (role === 'professional' && work === 'trades_field') {
    const trade: Trade = answers.trade ?? 'other';
    return {
      welcomeLine: `Example tasks for a ${TRADE_LABELS[trade].toLowerCase()} day are ready. Change or delete them anytime.`,
      tasks: buildTradeStarterTasks(trade),
    };
  }

  if (role === 'professional' && (work === 'client_services' || work === 'operations')) {
    return {
      jobName: profile.jobsEmphasis !== 'off' ? 'Example · Active client' : undefined,
      jobClient: 'Demo',
      welcomeLine: 'Example work items are ready. Remove them anytime.',
      tasks: [
        { text: 'Prep for client call', estimateMins: 30, onJob: true },
        { text: 'Send follow-up notes', estimateMins: 15, onJob: true },
        { text: eaters.includes('admin') ? 'Clear admin and quotes' : 'Clear inbox admin', estimateMins: 25 },
      ],
    };
  }

  if (role === 'professional' && work === 'creative') {
    return {
      jobName: 'Example · Current project',
      welcomeLine: 'Example project tasks are ready. Remove them anytime.',
      tasks: [
        { text: 'Sketch first pass', estimateMins: 60, onJob: true },
        { text: 'Gather references', estimateMins: 30, onJob: true },
        { text: 'Admin and invoices', estimateMins: 20 },
      ],
    };
  }

  if (role === 'student') {
    const tasks: StarterTaskSpec[] = [];
    if (pressures.includes('exams')) {
      tasks.push({ text: 'Make an exam revision plan', estimateMins: 30 });
      tasks.push({ text: 'Review key topics', estimateMins: 45 });
    } else if (pressures.includes('assignments')) {
      tasks.push({ text: 'Draft assignment outline', estimateMins: 40 });
      tasks.push({ text: 'Read the reading list', estimateMins: 35 });
    } else if (pressures.includes('research')) {
      tasks.push({ text: 'Summarise research notes', estimateMins: 45 });
      tasks.push({ text: 'Outline the next chapter', estimateMins: 40 });
    } else if (pressures.includes('group_projects')) {
      tasks.push({ text: 'Check in with the group', estimateMins: 15 });
      tasks.push({ text: 'Add your part to the draft', estimateMins: 40 });
    } else if (pressures.includes('classes_plus_work')) {
      tasks.push({ text: 'Plan classes around your shift', estimateMins: 20 });
      tasks.push({ text: 'Review lecture notes', estimateMins: 25 });
    } else {
      tasks.push({ text: 'Read assigned chapter', estimateMins: 45 });
      tasks.push({ text: 'Review lecture notes', estimateMins: 25 });
    }
    tasks.push({ text: 'Clear one small admin task', estimateMins: 15 });
    return {
      welcomeLine: 'Example study tasks are ready. Remove them anytime.',
      tasks,
    };
  }

  if (role === 'personal') {
    return {
      welcomeLine: 'A few everyday examples. Nothing is permanent.',
      tasks: [
        { text: 'Book an appointment', estimateMins: 15 },
        { text: 'Pay a bill', estimateMins: 10 },
        { text: help.includes('rolling_over') ? 'Finish one small thing' : 'Reply to that message', estimateMins: 10 },
      ],
    };
  }

  // knowledge_worker / other
  const focusTask = answers.dayFeel === 'interrupt_driven' || eaters.includes('meetings')
    ? 'Block a focus slot between meetings'
    : 'Block focus time for deep work';
  return {
    welcomeLine: 'Example tasks are ready. Remove them anytime.',
    tasks: [
      { text: focusTask, estimateMins: 50 },
      { text: help.includes('what_fits_today') ? 'List what fits today' : 'Triage messages', estimateMins: 20 },
      { text: 'Plan the next step on a project', estimateMins: 25 },
    ],
  };
}

export function isStarterTask(task: { source?: string | null }): boolean {
  return task.source === STARTER_SOURCE;
}

/**
 * Insert starter job + tasks for a newly onboarded user.
 * Best-effort and idempotent: failures are logged and never block onboarding.
 * Retrying after a dropped response must not duplicate examples.
 */
export async function seedStarterPack(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string,
  answers: OnboardingAnswers,
  profile: UserProfile
): Promise<{ taskCount: number; jobId: string | null }> {
  const spec = buildStarterPackSpec(answers, profile);
  const today = localDateStr(new Date());
  let jobId: string | null = null;

  try {
    // If the user already has any task, examples must not be added. This makes
    // a retry after a lost response safe and keeps existing users untouched.
    const { data: existingTasks } = await supabase
      .from('tasks')
      .select('id')
      .eq('user_id', userId)
      .limit(1);
    if (Array.isArray(existingTasks) && existingTasks.length > 0) {
      return { taskCount: 0, jobId: null };
    }

    if (spec.jobName && profile.jobsEmphasis !== 'off') {
      const { data: existingJob } = await supabase
        .from('jobs')
        .select('id')
        .eq('user_id', userId)
        .eq('name', spec.jobName)
        .limit(1);
      const reused = Array.isArray(existingJob) ? existingJob[0]?.id : existingJob?.id;
      if (reused) {
        jobId = reused as string;
      } else {
        const { data: job, error: jobErr } = await supabase
          .from('jobs')
          .insert({
            user_id: userId,
            name: spec.jobName,
            client: spec.jobClient ?? null,
          })
          .select('id')
          .single();
        if (!jobErr && job?.id) jobId = job.id as string;
      }
    }

    const rows = spec.tasks.map((t, i) => ({
      user_id: userId,
      text: t.text,
      status: 'pending',
      source: STARTER_SOURCE,
      estimate_mins: t.estimateMins,
      logged_mins: 0,
      due_today: true,
      surface_date: today,
      order_index: i,
      job_id: t.onJob && jobId ? jobId : null,
      original_input: '__dokkit_starter__',
      info: '',
    }));

    const { error } = await supabase.from('tasks').insert(rows);
    if (error) {
      console.error('[starterPack] insert tasks', error);
      return { taskCount: 0, jobId };
    }
    return { taskCount: rows.length, jobId };
  } catch (e) {
    console.error('[starterPack] seed failed', e);
    return { taskCount: 0, jobId: null };
  }
}

/** Remove all starter tasks (and example jobs with the Example · prefix). */
export async function clearStarterPack(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string
): Promise<void> {
  await supabase
    .from('tasks')
    .delete()
    .eq('user_id', userId)
    .eq('source', STARTER_SOURCE);

  await supabase
    .from('jobs')
    .delete()
    .eq('user_id', userId)
    .like('name', `${STARTER_JOB_NAME_PREFIX}%`);
}
