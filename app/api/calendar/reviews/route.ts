import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { listCalendarReviews, resolveCalendarReview } from '@/lib/calendar/meetingCalendar';

export async function GET(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  try {
    return NextResponse.json({ reviews: await listCalendarReviews(auth.userId) });
  } catch {
    return NextResponse.json({ error: 'Could not load calendar reviews.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:calendar-review`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });

  let body: { reviewId?: unknown; action?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  if (
    typeof body.reviewId !== 'string' ||
    !['use_google', 'keep_dokkit', 'undo'].includes(String(body.action))
  ) {
    return NextResponse.json({ error: 'reviewId and a valid action are required.' }, { status: 400 });
  }
  try {
    const result = await resolveCalendarReview({
      userId: auth.userId,
      reviewId: body.reviewId,
      action: body.action as 'use_google' | 'keep_dokkit' | 'undo',
    });
    if (result.status === 'conflict') {
      return NextResponse.json({ ok: false, conflict: true, error: result.error }, { status: 409 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The calendar review action did not finish.';
    await logError('server', 'calendar:reviews', new Error(message.slice(0, 200)), { stage: 'resolve' }, auth.userId);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
