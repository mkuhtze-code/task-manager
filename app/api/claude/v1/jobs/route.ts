import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyClaudeApiKey, auditClaudeApi } from '@/lib/claude/apiAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await verifyClaudeApiKey(req, 'read:jobs');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const [jobsResult, tasksResult] = await Promise.all([
    supabaseAdmin.from('jobs').select('id, name, client, location_text, created_at')
      .eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(500),
    supabaseAdmin.from('tasks').select('id, job_id, status, estimate_mins')
      .eq('user_id', auth.userId).neq('status', 'done').not('job_id', 'is', null).limit(2000),
  ]);
  if (jobsResult.error || tasksResult.error) {
    return NextResponse.json({ error: 'Could not read job register' }, { status: 503 });
  }
  const tasks = tasksResult.data ?? [];
  const jobs = (jobsResult.data ?? []).map((job) => {
    const open = tasks.filter((task) => task.job_id === job.id);
    return {
      id: job.id,
      name: job.name,
      client: job.client,
      location: job.location_text,
      openTaskCount: open.length,
      recordedEstimateMinutes: open.reduce((sum, task) => sum + Math.max(0, task.estimate_mins || 0), 0),
    };
  });
  await auditClaudeApi(auth.userId, auth.keyId, 'jobs.read', { jobCount: jobs.length });
  return NextResponse.json({ jobs });
}
