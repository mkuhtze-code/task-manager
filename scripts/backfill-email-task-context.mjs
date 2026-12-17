#!/usr/bin/env node
/**
 * Safe, one-time backfill for email tasks created before task email context.
 * Only uses an explicit proposal.createdTaskId and its linked inbound message.
 * Run without --apply to inspect; add --apply to write.
 */
import { createClient } from '@supabase/supabase-js';
import { parseInboundEmail } from '../lib/integrations/inboundEmailContent.ts';

const apply = process.argv.includes('--apply');
const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const url = rawUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

async function allBatches() {
  const rows = [];
  for (let from = 0; ; from += 100) {
    const { data, error } = await db.from('integration_proposals')
      .select('id,user_id,raw_text,proposals')
      .eq('source', 'email').eq('status', 'committed')
      .order('created_at', { ascending: true }).range(from, from + 99);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 100) break;
  }
  return rows;
}

function looksLikeTrailerTitle(value) {
  const text = String(value ?? '').trim();
  return /^(?:get outlook for (?:android|ios)|sent from my|sent from mail)/i.test(text) ||
    (/https?:\/\//i.test(text) && text.length < 240);
}

async function main() {
  const batches = await allBatches();
  const candidates = [];
  for (const batch of batches) {
    const proposals = Array.isArray(batch.proposals) ? batch.proposals : [];
    const created = proposals.filter((item) => item && item.status === 'created' && typeof item.createdTaskId === 'string');
    if (!created.length) continue;
    candidates.push({ batch, created });
  }
  console.log(`Committed email batches with clear task links: ${candidates.length}`);
  for (const { batch, created } of candidates) {
    const { data: message, error: messageError } = await db.from('inbound_messages')
      .select('subject,from_address,received_at,body_text')
      .eq('proposal_batch_id', batch.id).eq('user_id', batch.user_id)
      .order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (messageError) { console.error('Message lookup failed', batch.id, messageError.message); continue; }
    if (!message) { console.log('Skip (no linked message)', batch.id); continue; }
    const parsed = parseInboundEmail({
      subject: message.subject ?? '', from: message.from_address ?? '',
      receivedAt: message.received_at ?? null, text: message.body_text ?? '',
    });
    const ids = [...new Set(created.map((item) => item.createdTaskId))];
    const { data: tasks, error: taskError } = await db.from('tasks')
      .select('id,user_id,text,info,source_email_subject,source_email_summary,source_email_body')
      .eq('user_id', batch.user_id).in('id', ids);
    if (taskError) { console.error('Task lookup failed', batch.id, taskError.message); continue; }
    for (const task of tasks ?? []) {
      const patch = {};
      if (!task.source_email_subject) patch.source_email_subject = parsed.subject || null;
      if (!task.source_email_from) patch.source_email_from = parsed.from || null;
      if (!task.source_email_received_at && message.received_at) patch.source_email_received_at = message.received_at;
      if (!task.source_email_summary) patch.source_email_summary = parsed.summary || null;
      if (!task.source_email_body) patch.source_email_body = parsed.readableBody || null;
      if (!task.info?.trim() && parsed.summary) patch.info = parsed.summary;
      if (looksLikeTrailerTitle(task.text) && parsed.title) patch.text = parsed.title;
      if (!Object.keys(patch).length) continue;
      console.log(`${apply ? 'Update' : 'Would update'} task ${task.id}: ${JSON.stringify({ title: patch.text, info: patch.info || '(unchanged)', subject: patch.source_email_subject || '(unchanged)' })}`);
      if (apply) {
        const { error } = await db.from('tasks').update(patch).eq('id', task.id).eq('user_id', batch.user_id);
        if (error) throw error;
      }
    }
  }
  console.log(apply ? 'Backfill applied.' : 'Dry run only. Re-run with --apply to write.');
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
