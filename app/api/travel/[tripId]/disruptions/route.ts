import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { createTravelDisruption, listTravelDisruptions } from '@/lib/travel/travelDisruptionOperations';
import type { TravelDisruptionKind } from '@/lib/travel/travelDisruptionImpact';

export const runtime = 'nodejs';
const KINDS: TravelDisruptionKind[] = ['delay','cancellation','schedule_change','missed_connection','booking_change','closure','weather','other'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: { params: Promise<{ tripId: string }> | { tripId: string } }) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:read');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { tripId } = await context.params;
  if (!UUID.test(tripId)) return NextResponse.json({ error: 'A valid tripId is required.' }, { status: 400 });
  const limitValue = Number(request.nextUrl.searchParams.get('limit') ?? 100);
  try {
    return NextResponse.json(await listTravelDisruptions(auth.userId, { tripId, limit: limitValue }));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not read Travel disruptions.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ tripId: string }> | { tripId: string } }) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:manage');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { tripId } = await context.params;
  if (!UUID.test(tripId)) return NextResponse.json({ error: 'A valid tripId is required.' }, { status: 400 });
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A disruption object is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const allowed = ['requestId','kind','title','details','travelDocumentId','activityId','sourceKind','providerReference','observedAt','effectiveAt','originalStartAt','originalEndAt','revisedStartAt','revisedEndAt','confirmed'];
  if (Object.keys(body).some((key) => !allowed.includes(key)) ||
      typeof body.requestId !== 'string' || !UUID.test(body.requestId) ||
      typeof body.kind !== 'string' || !KINDS.includes(body.kind as TravelDisruptionKind) ||
      typeof body.title !== 'string' || !body.title.trim() || body.title.length > 200 ||
      body.confirmed !== true) {
    return NextResponse.json({ error: 'Supply a stable requestId, supported kind, title and confirmed:true after explicit review.' }, { status: 400 });
  }
  try {
    const result = await createTravelDisruption(auth.userId, { ...body, tripId } as never);
    return NextResponse.json(result, { status: result.alreadyExisted ? 200 : 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not record the Travel disruption.';
    const conflict = /already used|concurrently/i.test(message);
    return NextResponse.json({ error: message }, { status: conflict ? 409 : 400 });
  }
}
