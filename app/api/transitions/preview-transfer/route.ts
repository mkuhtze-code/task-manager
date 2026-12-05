import { NextResponse } from 'next/server';
import { GET as readDay } from '@/app/api/transitions/day/route';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { previewWorkspaceDayTransfer } from '@/lib/transitions/transitionTransferPreview';

export const runtime = 'nodejs';

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
async function readAssessment(request: Request, date: string) {
  const url = new URL(request.url);
  url.pathname = '/app/api/transitions/day';
  url.search = '';
  url.searchParams.set('date', date);
  const response = await readDay(new Request(url, { headers: request.headers }));
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

export async function POST(request: Request) {
  const machineAuth = await authenticateClaudeRequest(request, 'today:read');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A transfer preview request is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (Object.keys(body).some((key) => !['sourceDate','change'].includes(key)) || !validDate(body.sourceDate) ||
      !body.change || typeof body.change !== 'object' || Array.isArray(body.change)) return NextResponse.json({ error: 'A sourceDate and fixed commitment change are required.' }, { status: 400 });
  const change = body.change as Record<string, unknown>;
  if (Object.keys(change).some((key) => !['targetId','startAt','durationMins','title','place'].includes(key)) ||
      typeof change.targetId !== 'string' || !/^[0-9a-f-]{36}$/i.test(change.targetId) ||
      typeof change.startAt !== 'string' || !Number.isFinite(Date.parse(change.startAt)) ||
      (change.durationMins !== null && (!Number.isInteger(change.durationMins) || Number(change.durationMins) < 0 || Number(change.durationMins) > 1440)) ||
      (change.title !== undefined && (typeof change.title !== 'string' || change.title.length > 300)) ||
      (change.place !== undefined && change.place !== null && (typeof change.place !== 'string' || change.place.length > 500))) {
    return NextResponse.json({ error: 'The transfer requires a valid targetId, absolute startAt and optional duration, title and place.' }, { status: 400 });
  }
  const source = await readAssessment(request, body.sourceDate);
  if (!source.response.ok || !source.data.assessment) return NextResponse.json({ error: 'The source day assessment could not be read.' }, { status: source.response.status || 503 });
  const zone = source.data.assessment.timeZone;
  if (typeof zone !== 'string') return NextResponse.json({ error: 'The workspace timezone is unavailable.' }, { status: 503 });
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(change.startAt));
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  const targetDate = values.year + '-' + values.month + '-' + values.day;
  const startMinute = Number(values.hour) * 60 + Number(values.minute);
  if (!validDate(targetDate) || targetDate === body.sourceDate) return NextResponse.json({ error: 'Use the same-day preview for same-day changes; this endpoint handles moves between different workspace-local dates.' }, { status: 400 });
  const destination = await readAssessment(request, targetDate);
  if (!destination.response.ok || !destination.data.assessment) return NextResponse.json({ error: 'The destination day assessment could not be read.' }, { status: destination.response.status || 503 });
  try {
    return NextResponse.json(previewWorkspaceDayTransfer(source.data.assessment, destination.data.assessment, {
      targetId: change.targetId,
      startMinute,
      durationMins: change.durationMins as number | null,
      title: change.title as string | undefined,
      place: change.place as string | null | undefined,
    }), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The transfer could not be assessed.' }, { status: 400 });
  }
}
