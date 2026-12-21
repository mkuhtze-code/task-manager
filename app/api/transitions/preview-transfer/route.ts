import { NextRequest, NextResponse } from 'next/server';
import { GET as readClaudeDay } from '@/app/api/claude/v1/day/route';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';
import { GET as readDay } from '@/app/api/transitions/day/route';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { previewWorkspaceDayTransfer } from '@/lib/transitions/transitionTransferPreview';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';

export const runtime = 'nodejs';

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
async function readAssessment(request: Request, date?: string, machine = false, timeZone?: string) {
  const url = new URL(request.url);
  url.pathname = machine ? '/app/api/claude/v1/day' : '/app/api/transitions/day';
  url.search = '';
  if (date) url.searchParams.set('date', date);
  if (timeZone) url.searchParams.set('timeZone', timeZone);
  const response = machine
    ? await readClaudeDay(new NextRequest(url, { headers: request.headers }))
    : await readDay(new Request(url, { headers: request.headers }));
  const data = await response.json().catch(() => ({}));
  if (machine && response.ok) {
    data.assessment = assessWorkspaceDayTransitions({
      day: data.day, timeZone: data.timeZone, openWork: data.openWork ?? [],
      commitments: data.commitments ?? [], jobs: data.jobs ?? [], travel: data.travel ?? null,
    });
  }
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
  if (Object.keys(body).some((key) => !['sourceAt','sourceDate','change','timeZone'].includes(key)) ||
      !body.change || typeof body.change !== 'object' || Array.isArray(body.change)) return NextResponse.json({ error: 'A source date or instant and fixed commitment change are required.' }, { status: 400 });
  if (body.timeZone !== undefined) {
    if (typeof body.timeZone !== 'string' || !body.timeZone.trim()) return NextResponse.json({ error: 'timeZone must be a valid IANA time-zone name.' }, { status: 400 });
    try { new Intl.DateTimeFormat('en', { timeZone: body.timeZone }).format(new Date(0)); }
    catch { return NextResponse.json({ error: 'timeZone must be a valid IANA time-zone name.' }, { status: 400 }); }
  }
  const requestedTimeZone = typeof body.timeZone === 'string' ? body.timeZone : undefined;
  const change = body.change as Record<string, unknown>;
  // Accept common agent aliases and clock forms for the moved commitment.
  if (change.targetId === undefined) {
    const alias = change.taskId ?? change.meetingId ?? change.commitmentId ?? change.id;
    if (typeof alias === 'string' && alias.trim()) change.targetId = alias.trim();
    delete change.taskId; delete change.meetingId; delete change.commitmentId; delete change.id;
  }
  if (change.startMinute === undefined && typeof change.startTime === 'string') change.startMinute = change.startTime;
  delete change.startTime;
  if (typeof change.startMinute === 'string') {
    const text = change.startMinute.trim().toLowerCase();
    const clock = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
    if (clock) {
      let hour = Number(clock[1]);
      const minute = clock[2] === undefined ? 0 : Number(clock[2]);
      if (clock[3] === 'pm' && hour < 12) hour += 12;
      if (clock[3] === 'am' && hour === 12) hour = 0;
      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && (clock[3] || clock[2] !== undefined)) {
        change.startMinute = hour * 60 + minute;
      } else if (!clock[3] && clock[2] === undefined && /^\d{1,4}$/.test(text)) change.startMinute = Number(text);
    } else if (/^\d{1,4}$/.test(text)) change.startMinute = Number(text);
  }
  if (body.sourceDate === undefined && typeof change.sourceDate === 'string') {
    body.sourceDate = change.sourceDate;
    delete change.sourceDate;
  }
  if (Object.keys(change).some((key) => !['targetId','startAt','targetDate','startMinute','durationMins','title','place'].includes(key)) ||
      typeof change.targetId !== 'string' || !/^[0-9a-f-]{36}$/i.test(change.targetId) ||
      (change.durationMins !== undefined && change.durationMins !== null && (!Number.isInteger(change.durationMins) || Number(change.durationMins) < 0 || Number(change.durationMins) > 1440)) ||
      (change.title !== undefined && (typeof change.title !== 'string' || change.title.length > 300)) ||
      (change.place !== undefined && change.place !== null && (typeof change.place !== 'string' || change.place.length > 500))) {
    return NextResponse.json({ error: 'The transfer requires a valid targetId and optional duration, title and place.' }, { status: 400 });
  }
  let sourceDate: string;
  let targetDate: string;
  let startMinute: number;
  const absoluteMode = typeof body.sourceAt === 'string' && Number.isFinite(Date.parse(body.sourceAt)) &&
    typeof change.startAt === 'string' && Number.isFinite(Date.parse(change.startAt));
  const wallClockMode = validDate(body.sourceDate) && validDate(change.targetDate) &&
    Number.isInteger(change.startMinute) && Number(change.startMinute) >= 0 && Number(change.startMinute) <= 1439;
  if (absoluteMode) {
    const initial = await readAssessment(request, undefined, machineAuth.ok, requestedTimeZone);
    if (!initial.response.ok || !initial.data.assessment) return NextResponse.json({ error: 'The workspace day and timezone could not be read.' }, { status: initial.response.status || 503 });
    const zone = initial.data.assessment.timeZone;
    if (typeof zone !== 'string') return NextResponse.json({ error: 'The workspace timezone is unavailable.' }, { status: 503 });
    const localParts = (instant: string) => {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date(instant));
      return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
    };
    const sourceParts = localParts(body.sourceAt as string);
    const targetParts = localParts(change.startAt as string);
    sourceDate = sourceParts.year + '-' + sourceParts.month + '-' + sourceParts.day;
    targetDate = targetParts.year + '-' + targetParts.month + '-' + targetParts.day;
    startMinute = Number(targetParts.hour) * 60 + Number(targetParts.minute);
  } else if (wallClockMode) {
    sourceDate = body.sourceDate as string;
    targetDate = change.targetDate as string;
    startMinute = Number(change.startMinute);
  } else {
    return NextResponse.json({ error: 'Supply sourceAt and startAt instants, or sourceDate, targetDate and startMinute workspace-local values.' }, { status: 400 });
  }
  if (!validDate(sourceDate) || !validDate(targetDate)) return NextResponse.json({ error: 'The source or destination workspace-local date could not be resolved.' }, { status: 400 });
  const destination = await readAssessment(request, targetDate, machineAuth.ok, requestedTimeZone);
  if (!destination.response.ok || !destination.data.assessment) return NextResponse.json({ error: 'The destination day assessment could not be read.' }, { status: destination.response.status || 503 });
  try {
    const durationMins = change.durationMins === undefined ? null : change.durationMins as number | null;
    if (sourceDate === targetDate) {
      return NextResponse.json(previewWorkspaceDayChange(destination.data.assessment, {
        operation: 'update', targetId: change.targetId, startMinute, durationMins,
        title: change.title as string | undefined, place: change.place as string | null | undefined,
      }), { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const source = await readAssessment(request, sourceDate, machineAuth.ok, requestedTimeZone);
    if (!source.response.ok || !source.data.assessment) return NextResponse.json({ error: 'The source day assessment could not be read.' }, { status: source.response.status || 503 });
    const targetId = change.targetId as string;
    // A non-fixed task (no stored clock time) is not in the transition sequence.
    // It can still be previewed as a move because the destination time is explicit.
    const sourceOpenWork = Array.isArray((source.data as Record<string, unknown>).openWork)
      ? (source.data as { openWork: Array<Record<string, any>> }).openWork
      : [];
    const fallbackTask = source.data.assessment.sequence.some((item: { id: string }) => item.id === targetId)
      ? null
      : sourceOpenWork.find((task) => task.id === targetId && !['done', 'completed', 'closed'].includes(String(task.status))) ?? null;
    const fallbackMoved = fallbackTask ? {
      id: targetId,
      kind: 'task' as const,
      title: String(fallbackTask.title ?? fallbackTask.text ?? 'Task'),
      startMinute: typeof fallbackTask.intendedTime === 'string' ? (() => { const [h, m] = fallbackTask.intendedTime.split(':').map(Number); return h * 60 + m; })() : startMinute,
      durationMins: typeof fallbackTask.durationKnown === 'boolean' && fallbackTask.durationKnown && typeof fallbackTask.remainingEstimateMins === 'number' ? fallbackTask.remainingEstimateMins : null,
      jobContext: fallbackTask.job ?? null,
      place: typeof fallbackTask.place === 'string' ? fallbackTask.place : null,
    } : null;
    return NextResponse.json(previewWorkspaceDayTransfer(source.data.assessment, destination.data.assessment, {
      targetId, startMinute, durationMins,
      title: change.title as string | undefined, place: change.place as string | null | undefined,
    }, fallbackMoved), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The transfer could not be assessed.' }, { status: 400 });
  }
}
