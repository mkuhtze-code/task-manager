import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';

export const runtime = 'nodejs';

function validDate(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function POST(request: Request) {
  const machineAuth = await authenticateClaudeRequest(request, 'jobs:read');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A preview request is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const change = body.change;
  if (Object.keys(body).some((key) => key !== 'change') || !change || typeof change !== 'object' || Array.isArray(change)) {
    return NextResponse.json({ error: 'A date-only Job change is required.' }, { status: 400 });
  }
  const proposal = change as Record<string, unknown>;
  if (Object.keys(proposal).some((key) => !['jobId','scheduledDate'].includes(key)) ||
      typeof proposal.jobId !== 'string' || !/^[0-9a-f-]{36}$/i.test(proposal.jobId) ||
      !validDate(proposal.scheduledDate)) {
    return NextResponse.json({ error: 'A valid jobId and scheduledDate (YYYY-MM-DD or null) are required.' }, { status: 400 });
  }
  const { data: job, error } = await supabaseAdmin.from('jobs')
    .select('id,name,scheduled_date,location_text').eq('id', proposal.jobId).eq('user_id', auth.userId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not read the Job.' }, { status: 503 });
  if (!job) return NextResponse.json({ error: 'The Job does not belong to this workspace.' }, { status: 404 });
  const fromDate = job.scheduled_date ?? null;
  const toDate = proposal.scheduledDate;
  if (fromDate === toDate) {
    return NextResponse.json({ impacts: [], dateOnlyChanges: [], baselineStatusCounts: {}, projectedStatusCounts: {}, sequence: [], authority: 'preview_only', persistedRecordsChanged: false });
  }
  const dates = [fromDate, toDate].filter((value): value is string => typeof value === 'string');
  const { data: related, error: relatedError } = dates.length
    ? await supabaseAdmin.from('jobs').select('id,name,scheduled_date,location_text').eq('user_id', auth.userId).in('scheduled_date', dates)
    : { data: [], error: null };
  if (relatedError) return NextResponse.json({ error: 'Could not read date-only Job context.' }, { status: 503 });
  const contextFor = (date: string | null) => date ? (related ?? [])
    .filter((item) => item.scheduled_date === date && item.id !== job.id)
    .map((item) => ({ id: item.id, name: item.name, location: item.location_text ?? null, scheduledDate: date })) : [];
  return NextResponse.json({
    impacts: [],
    dateOnlyChanges: [{
      jobId: job.id, title: job.name, fromDate, toDate,
      sourceDayJobs: contextFor(fromDate),
      destinationDayJobs: contextFor(toDate),
      note: 'This is a date-only Job anchor. It does not create a timed commitment or reserve a clock window.',
    }],
    baselineStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 0 },
    projectedStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 0 },
    sequence: [],
    authority: 'preview_only',
    persistedRecordsChanged: false,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
