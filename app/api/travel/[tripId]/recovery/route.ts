import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { assessTravelDisruptionRecovery } from '@/lib/travel/travelDisruptionOperations';

export const runtime = 'nodejs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, context: { params: Promise<{ tripId: string }> | { tripId: string } }) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:read');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { tripId } = await context.params;
  if (!UUID.test(tripId)) return NextResponse.json({ error: 'A valid tripId is required.' }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A recovery comparison is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (Object.keys(body).some((key) => !['disruptionId','options'].includes(key)) ||
      typeof body.disruptionId !== 'string' || !UUID.test(body.disruptionId) ||
      !Array.isArray(body.options) || body.options.length < 1 || body.options.length > 20) {
    return NextResponse.json({ error: 'Supply a disruptionId and between 1 and 20 recovery options.' }, { status: 400 });
  }
  const allowed = ['id','label','proposedArrivalAt','transferEstimateMins','bookingUrl','sourceLabel'];
  for (const option of body.options) {
    if (!option || typeof option !== 'object' || Array.isArray(option) ||
        Object.keys(option).some((key) => !allowed.includes(key))) {
      return NextResponse.json({ error: 'Recovery options contain unsupported fields.' }, { status: 400 });
    }
    const item = option as Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id.trim() || typeof item.label !== 'string' || !item.label.trim() ||
        item.label.length > 200 ||
        (item.proposedArrivalAt !== null && item.proposedArrivalAt !== undefined &&
          (typeof item.proposedArrivalAt !== 'string' || !Number.isFinite(Date.parse(item.proposedArrivalAt)))) ||
        (item.transferEstimateMins !== undefined && item.transferEstimateMins !== null &&
          (!Number.isInteger(item.transferEstimateMins) || Number(item.transferEstimateMins) < 0 || Number(item.transferEstimateMins) > 1440)) ||
        (item.bookingUrl !== undefined && item.bookingUrl !== null && typeof item.bookingUrl !== 'string') ||
        (item.sourceLabel !== undefined && item.sourceLabel !== null && typeof item.sourceLabel !== 'string')) {
      return NextResponse.json({ error: 'Each option requires an id, label, valid proposedArrivalAt and optional transfer estimate or provider link.' }, { status: 400 });
    }
  }
  try {
    const result = await assessTravelDisruptionRecovery(auth.userId, {
      tripId,
      disruptionId: body.disruptionId,
      options: body.options as never,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not assess Travel recovery options.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
