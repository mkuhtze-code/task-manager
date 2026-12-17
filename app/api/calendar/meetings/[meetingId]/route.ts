import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import {
  listMeetingCalendarState,
  pushMeetingToGoogle,
  updateGoogleFromDokkit,
} from '@/lib/calendar/meetingCalendar';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { meetingId } = await params;
  try {
    const state = await listMeetingCalendarState(auth.userId, meetingId);
    return NextResponse.json(state);
  } catch (error) {
    await logError('server', 'calendar:meeting', error, { stage: 'read', meetingId }, auth.userId);
    return NextResponse.json({ error: 'Could not load calendar status for this meeting.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:calendar-meeting-push`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });

  const { meetingId } = await params;
  let body: { action?: unknown; calendarId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  try {
    if (body.action === 'push') {
      if (typeof body.calendarId !== 'string' || !body.calendarId) {
        return NextResponse.json({ error: 'Choose a Google calendar first.' }, { status: 400 });
      }
      const result = await pushMeetingToGoogle({
        userId: auth.userId,
        meetingId,
        externalCalendarId: body.calendarId,
      });
      if (result.status === 'conflict') {
        return NextResponse.json({
          ok: false,
          conflict: true,
          review: result.review,
          error: 'Google changed this event first. Review the change before updating Google.',
        }, { status: 409 });
      }
      return NextResponse.json({
        ok: true,
        status: result.status,
        link: {
          id: result.link.id,
          provider_calendar_id: result.link.provider_calendar_id,
          link_state: result.link.link_state,
        },
      });
    }
    if (body.action === 'update_google') {
      const result = await updateGoogleFromDokkit({ userId: auth.userId, meetingId });
      if (result.status === 'conflict') {
        return NextResponse.json({
          ok: false,
          conflict: true,
          review: result.review,
          error: 'Google changed this event first. Review the change before updating Google.',
        }, { status: 409 });
      }
      return NextResponse.json({
        ok: true,
        status: result.status,
        upToDate: result.status === 'up_to_date',
        message: result.status === 'up_to_date' ? 'Google already has the current meeting details.' : 'Google Calendar updated.',
      });
    }
    return NextResponse.json({ error: 'Unknown calendar action.' }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The calendar action did not finish.';
    await logError('server', 'calendar:meeting', new Error(message.slice(0, 200)), { stage: 'write', meetingId }, auth.userId);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
