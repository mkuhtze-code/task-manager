import { NextResponse } from 'next/server';
import { GET as readDay } from '@/app/api/transitions/day/route';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';

export const runtime = 'nodejs';

/** Preview one proposed day change against the authenticated canonical day projection. */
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
      typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) ||
      !body.change || typeof body.change !== 'object' || Array.isArray(body.change)) {
    return NextResponse.json({ error: 'A date and proposed change are required.' }, { status: 400 });
  }
  const change = body.change as Record<string, unknown>;
  const common = ['operation','startMinute','durationMins','place','title'];
  const allowed = change.operation === 'create' ? [...common,'proposalId','kind'] :
    change.operation === 'update' ? [...common,'targetId'] : [];
  if (!allowed.length || Object.keys(change).some((key) => !allowed.includes(key))) {
    return NextResponse.json({ error: 'Only a supported create or update preview is accepted.' }, { status: 400 });
  }
  const dayUrl = new URL(request.url);
  dayUrl.pathname = '/app/api/transitions/day';
  dayUrl.search = '';
  dayUrl.searchParams.set('date', body.date);
  const dayResponse = await readDay(new Request(dayUrl, { headers: request.headers }));
  if (!dayResponse.ok) {
    const failure = await dayResponse.json().catch(() => ({}));
    return NextResponse.json({ error: typeof failure.error === 'string' ? failure.error : 'The workspace day could not be read.' }, { status: dayResponse.status });
  }
  const dayData = await dayResponse.json();
  if (!dayData.assessment) return NextResponse.json({ error: 'The canonical day assessment is unavailable.' }, { status: 503 });
  try {
    return NextResponse.json(previewWorkspaceDayChange(dayData.assessment, change as never), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The proposed change could not be assessed.' }, { status: 400 });
  }
}
