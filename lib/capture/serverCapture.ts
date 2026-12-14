/**
 * One server-side Capture entry point.
 *
 * Email ingest and agent/Claude proposals must interpret text exactly as the
 * typed UI does. This module loads the same context and the same learned,
 * user-accepted corrections, then calls the single interpretation seam.
 *
 * The rewrite itself still happens once, inside `interpretCapture`. Routes
 * must not add their own lexicon or replacement logic.
 */

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { interpretCapture } from './interpret';
import type { CaptureInterpretation } from './proposal';
import { jobCodesFromName, type CaptureGraphContext } from './resolve';
import type { CaptureSpeechCorrectionEntry } from './speechDictionary';
import {
  LEARNED_KINDS,
  type LearnedLexiconEvidence,
  type LearnedLexiconKind,
  type LearnedLexiconOrigin,
} from './learnedLexicon';

export type ServerCaptureContext = {
  graph: CaptureGraphContext;
  acceptedCorrections: CaptureSpeechCorrectionEntry[];
  /** Durable mirror of the personal model's learned rules. */
  learnedEvidence: LearnedLexiconEvidence[];
};

const EMPTY_GRAPH: CaptureGraphContext = { tasks: [], jobs: [], places: [] };
const LEARNED_ORIGINS: LearnedLexiconOrigin[] = [
  'explicit_correction',
  'name_alias',
  'repeated_usage',
];

function validCorrections(rows: unknown): CaptureSpeechCorrectionEntry[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const { source_token, target_token } = row as Record<string, unknown>;
    if (typeof source_token !== 'string' || typeof target_token !== 'string') return [];
    return [{ source_token, target_token }];
  });
}

function validLearnedEvidence(rows: unknown): LearnedLexiconEvidence[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const { source_token, target_token, origin, evidence_count, kind } = row as Record<string, unknown>;
    if (typeof source_token !== 'string' || typeof target_token !== 'string') return [];
    if (typeof origin !== 'string' || !LEARNED_ORIGINS.includes(origin as LearnedLexiconOrigin)) return [];
    if (typeof evidence_count !== 'number' || !Number.isFinite(evidence_count)) return [];
    return [{
      spoken: source_token,
      preferred: target_token,
      origin: origin as LearnedLexiconOrigin,
      evidence: evidence_count,
      kind: typeof kind === 'string' && LEARNED_KINDS.includes(kind as LearnedLexiconKind)
        ? kind as LearnedLexiconKind
        : 'word',
    }];
  });
}

/**
 * Load the authorised task/job/place graph and the user's accepted token
 * corrections in one round trip group.
 *
 * A missing dictionary table (migration not applied) must not block capture.
 * Context failures do block it, because acting without the user's work would
 * create duplicates.
 */
export async function loadServerCaptureContext(
  userId: string,
): Promise<{ context: ServerCaptureContext; error: string | null }> {
  const [tasks, jobs, savedPlaces, corrections, learned] = await Promise.all([
    supabaseAdmin.from('tasks')
      .select('id,text,status,job_id,surface_date,due_date')
      .eq('user_id', userId).neq('status', 'done'),
    supabaseAdmin.from('jobs').select('id,name,client,location_text').eq('user_id', userId),
    supabaseAdmin.from('saved_places').select('id,name,keywords').eq('user_id', userId),
    supabaseAdmin.from('capture_speech_dictionary')
      .select('source_token,target_token').eq('user_id', userId),
    supabaseAdmin.from('capture_learned_rules')
      .select('source_token,target_token,origin,evidence_count,kind').eq('user_id', userId),
  ]);

  if (tasks.error || jobs.error || savedPlaces.error) {
    return {
      context: {
        graph: EMPTY_GRAPH,
        acceptedCorrections: [],
        learnedEvidence: [],
      },
      error: 'Could not load the authorised Capture context.',
    };
  }

  const jobRows = jobs.data ?? [];
  const graph: CaptureGraphContext = {
    tasks: (tasks.data ?? []).map((task) => ({
      id: task.id,
      text: task.text,
      status: task.status,
      jobId: task.job_id,
      surfaceDate: task.surface_date,
      dueDate: task.due_date,
    })),
    jobs: jobRows.map((job) => ({
      id: job.id,
      name: job.name,
      aliases: job.location_text ? [job.location_text] : [],
      client: job.client ?? null,
      codes: jobCodesFromName(job.name),
    })),
    places: [
      ...(savedPlaces.data ?? []).map((place) => ({
        id: place.id,
        name: place.name,
        keywords: place.keywords ?? [],
      })),
      ...jobRows
        .filter((job) => !!job.location_text)
        .map((job) => ({ id: job.id, name: job.location_text as string })),
    ],
  };

  return {
    context: {
      graph,
      acceptedCorrections: corrections.error ? [] : validCorrections(corrections.data),
      learnedEvidence: learned.error ? [] : validLearnedEvidence(learned.data),
    },
    error: null,
  };
}

/** Workspace names and aliases, identical to the typed Capture lexicon. */
export function captureLexicon(graph: CaptureGraphContext): string[] {
  return [
    ...graph.jobs.flatMap((job) => [job.name, ...(job.aliases ?? [])]),
    ...graph.places.flatMap((place) => [place.name, ...(place.keywords ?? [])]),
  ];
}

/**
 * Interpret server-supplied text through the shared deterministic compiler,
 * with the learned evidence the user has already accepted.
 */
export function interpretServerCapture(input: {
  text: string;
  userId: string;
  todayIso: string;
  context: ServerCaptureContext;
}): CaptureInterpretation {
  return interpretCapture({
    text: input.text,
    source: 'text',
    todayIso: input.todayIso,
    userId: input.userId,
    lexicon: captureLexicon(input.context.graph),
    acceptedCorrections: input.context.acceptedCorrections,
    learnedEvidence: input.context.learnedEvidence,
  });
}
