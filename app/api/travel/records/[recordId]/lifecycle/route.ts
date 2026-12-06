import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { reviseTravelRecord } from '@/lib/travel/travelRecordOperations';
import { TRAVEL_BOOKING_STATUSES, type TravelBookingStatus } from '@/lib/travel/travelBookingLifecycle';

export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ recordId: string }> | { recordId: string } },
) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:manage');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { recordId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(recordId)) return NextResponse.json({ error: 'A valid recordId is required.' }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A lifecycle change object is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (Object.keys(body).some((key) => !['expectedUpdatedAt','bookingStatus','confirmed'].includes(key)) ||
      typeof body.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(body.expectedUpdatedAt)) ||
      typeof body.bookingStatus !== 'string' || !TRAVEL_BOOKING_STATUSES.includes(body.bookingStatus as TravelBookingStatus) ||
      body.confirmed !== true) {
    return NextResponse.json({ error: 'Supply expectedUpdatedAt, a supported bookingStatus and confirmed:true.' }, { status: 400 });
  }
  try {
    const result = await reviseTravelRecord(auth.userId, {
      recordId,
      expectedUpdatedAt: body.expectedUpdatedAt,
      changes: { bookingStatus: body.bookingStatus as TravelBookingStatus },
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Travel lifecycle update failed.';
    const conflict = /changed since|changed while|cannot move|terminal/i.test(message);
    return NextResponse.json({ error: message }, { status: conflict ? 409 : 400 });
  }
}
