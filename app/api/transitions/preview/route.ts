import { NextResponse } from 'next/server';
import { GET as readDay } from '@/app/api/transitions/day/route';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';

export const runtime = 'nodejs';

function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

async function readAssessment(request: Request, date?: string) {
  const url = new URL(request.url);
  url.pathname = '/app/api/transitions/day';
  url.search = '';
  if (date) url.searchParams.set('date', date);
  const response = await readDay(new Request(url, { headers: request.headers }));
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A preview request object is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (Object.keys(body).some((key) => !['date','change'].includes(key)) ||
      (body.date !== undefined && !validDay(body.date)) ||
      !body.change || typeof body.change !== 'object' || Array.isArray(body.change)) {
    return NextResponse.json({ error: 'A valid date or fixed startAt, and proposed change are required.' }, { status: 400 });
  }
  const change = body.change as Record<string, unknown>;
  const common = ['operation','startMinute','startAt','durationMins','place','title'];
  const allowed = change.operation === 'create' ? [...common,'proposalId','kind'] :
    change.operation === 'update' ? [...common,'targetId'] : [];
  if (!allowed.length || Object.keys(change).some((key) => !allowed.includes(key))) {
    return NextResponse.json({ error: 'Only a supported create or update preview is accepted.' }, { status: 400 });
  }
  if (change.startAt !== undefined && (typeof change.startAt !== 'string' || !Number.isFinite(Date.parse(change.startAt)))) {
    return NextResponse.json({ error: 'startAt must be a valid absolute date-time.' }, { status: 400 });
  }
  if (change.startAt === undefined && !validDay(body.date)) {
    return NextResponse.json({ error: 'A workspace date is required when startMinute is supplied.' }, { status: 400 });
  }

  const initial = await readAssessment(request, validDay(body.date) ? body.date : undefined);
  if (!initial.response.ok) {
    return NextResponse.json({ error: typeof initial.data.error === 'string' ? initial.data.error : 'The workspace day could not be read.' }, { status: initial.response.status });
  }
  let date = validDay(body.date) ? body.date : initial.data.assessment?.day;
  const normalizedChange: Record<string, unknown> = { ...change };
  if (typeof change.startAt === 'string') {
    const zone = initial.data.assessment?.timeZone;
    if (typeof zone !== 'string') return NextResponse.json({ error: 'The workspace timezone is unavailable.' }, { status: 503 });
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(change.startAt));
    const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
    const instantDay = values.year + '-' + values.month + '-' + values.day;
    if (validDay(body.date) && body.date !== instantDay) {
      return NextResponse.json({ error: 'The supplied date does not match startAt in the workspace timezone.' }, { status: 400 });
    }
    date = instantDay;
    normalizedChange.startMinute = Number(values.hour) * 60 + Number(values.minute);
    delete normalizedChange.startAt;
  }
  if (!validDay(date)) return NextResponse.json({ error: 'Could not resolve the workspace-local date.' }, { status: 400 });

  const day = date === initial.data.assessment?.day ? initial : await readAssessment(request, date);
  if (!day.response.ok) {
    return NextResponse.json({ error: typeof day.data.error === 'string' ? day.data.error : 'The target workspace day could not be read.' }, { status: day.response.status });
  }
  if (!day.data.assessment) return NextResponse.json({ error: 'The canonical day assessment is unavailable.' }, { status: 503 });
  try {
    return NextResponse.json(previewWorkspaceDayChange(day.data.assessment, normalizedChange as never), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The proposed change could not be assessed.' }, { status: 400 });
  }
}
