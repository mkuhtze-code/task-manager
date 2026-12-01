import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { interpretCapture } from '@/lib/capture/interpret';
import { resolveCaptureProposals, type CaptureGraphContext } from '@/lib/capture/resolve';
import { normalizePoliteEmailRequests } from '@/lib/capture/parseDroppedEmail';

function validTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try { new Intl.DateTimeFormat('en-NZ', { timeZone: value }).format(new Date()); return true; }
  catch { return false; }
}

function localDateInZone(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const year = part('year'), month = part('month'), day = part('day');
  if (!year || !month || !day) throw new Error('Could not determine workspace-local date.');
  return `${year}-${month}-${day}`;
}

export async function stageInboundEmail(userId: string, rawText: string, timeZone?: string) {
  const [tasks, jobs, savedPlaces, settings] = await Promise.all([
    supabaseAdmin.from('tasks').select('id,text,status,job_id,surface_date,due_date').eq('user_id', userId).neq('status', 'done'),
    supabaseAdmin.from('jobs').select('id,name,location_text').eq('user_id', userId),
    supabaseAdmin.from('saved_places').select('id,name,keywords').eq('user_id', userId),
    supabaseAdmin.from('user_settings').select('timezone').eq('user_id', userId).maybeSingle(),
  ]);
  if (tasks.error || jobs.error || savedPlaces.error || settings.error) {
    throw new Error('Could not load authorised Capture context.');
  }
  const graph: CaptureGraphContext = {
    tasks: (tasks.data ?? []).map((t) => ({ id:t.id, text:t.text, status:t.status, jobId:t.job_id, surfaceDate:t.surface_date, dueDate:t.due_date })),
    jobs: (jobs.data ?? []).map((j) => ({ id:j.id, name:j.name, aliases:j.location_text ? [j.location_text] : [] })),
    places: [
      ...(savedPlaces.data ?? []).map((p) => ({ id:p.id, name:p.name, keywords:p.keywords ?? [] })),
      ...(jobs.data ?? []).filter((j) => !!j.location_text).map((j) => ({ id:j.id, name:j.location_text as string })),
    ],
  };
  const workspaceTimeZone = validTimeZone(timeZone) ? timeZone
    : validTimeZone(settings.data?.timezone) ? settings.data.timezone : 'UTC';
  const todayIso = localDateInZone(workspaceTimeZone);
  // Keep the stored source untouched for audit, but run the newest email body
  // through the same polite-request normalisation used by dragged email.
  const headerBody = /\r?\n\r?\n/.exec(rawText);
  const captureText = headerBody?.index != null
    ? rawText.slice(0, headerBody.index + headerBody[0].length) + normalizePoliteEmailRequests(rawText.slice(headerBody.index + headerBody[0].length))
    : rawText;
  const interpretation = interpretCapture({
    text: captureText, source:'text', todayIso, userId,
    lexicon: graph.jobs.flatMap((j) => [j.name, ...(j.aliases ?? [])]),
  });
  if (!interpretation.proposals.length) return null;
  const proposals = resolveCaptureProposals({ rawText, proposals:interpretation.proposals, context:graph }).map((p) => ({
    ...p, jobName:p.jobId ? graph.jobs.find((j) => j.id === p.jobId)?.name ?? null : null,
    selected:true, status:'pending' as const, idempotencyTaskId:p.idempotencyTaskId ?? randomUUID(), createdTaskId:null,
  }));
  const id = randomUUID();
  const { data, error } = await supabaseAdmin.from('integration_proposals').insert({
    id, user_id:userId, token_id:null, source:'email', raw_text:rawText.slice(0,20000),
    proposals, status:'needs_review',
  }).select('id,created_at,expires_at').single();
  if (error || !data) throw new Error('Could not stage inbound email proposals.');
  return { id:data.id, proposals, createdAt:data.created_at, expiresAt:data.expires_at };
}
