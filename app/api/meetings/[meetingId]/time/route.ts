import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseMeetings } from '@/lib/billing/serverEntitlements';
import {
  cleanJobTimeMins,
  isJobTimeTask,
  jobTimeMarker,
  meetingHasEnded,
} from '@/lib/meetings/jobTime';

export const runtime = 'nodejs';

type Context = { params: { meetingId: string } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Write the actual time of one commitment to its linked Job.
 *
 * The answer is the only source of time. One done task holds it, with the
 * record id as the task id and a provenance marker in original_input, so a
 * second answer corrects the same row instead of adding another. The booked
 * length is never written as actual.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const userId = auth.userId;

  if (!UUID.test(params.meetingId)) {
    return NextResponse.json({ error: 'Invalid meeting id.' }, { status: 400 });
  }

  const gate = await assertCanUseMeetings(userId);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch { body = {}; }
  const minutes = cleanJobTimeMins(body.minutes);
  if (minutes == null) {
    return NextResponse.json({ error: 'Give the time in whole minutes from 1 to 1440.' }, { status: 400 });
  }

  const { data: meeting, error: meetingError } = await supabaseAdmin
    .from('meetings')
    .select('id,text,job_id,location_text,lat,lng,start_time,duration_mins,status')
    .eq('id', params.meetingId)
    .eq('user_id', userId)
    .maybeSingle();
  if (meetingError) return NextResponse.json({ error: 'Could not load the commitment.' }, { status: 503 });
  if (!meeting) return NextResponse.json({ error: 'Meeting not found.' }, { status: 404 });
  if (!meeting.job_id) return NextResponse.json({ error: 'Link a Job before adding time.' }, { status: 409 });
  if (!meetingHasEnded(meeting)) {
    return NextResponse.json({ error: 'This commitment has not ended yet.' }, { status: 409 });
  }

  const { data: job, error: jobError } = await supabaseAdmin
    .from('jobs')
    .select('id')
    .eq('id', meeting.job_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (jobError) return NextResponse.json({ error: 'Could not verify the linked Job.' }, { status: 503 });
  if (!job) return NextResponse.json({ error: 'The linked Job is no longer available.' }, { status: 409 });

  const title = (typeof meeting.text === 'string' ? meeting.text.trim() : '') || 'Meeting time';
  const startMs = meeting.start_time ? new Date(meeting.start_time).getTime() : NaN;
  const duration = typeof meeting.duration_mins === 'number' ? meeting.duration_mins : 0;
  const endedAt = Number.isFinite(startMs)
    ? new Date(startMs + Math.max(0, duration) * 60_000).toISOString()
    : new Date().toISOString();

  const { data: existing, error: existingError } = await supabaseAdmin
    .from('tasks')
    .select('id,original_input')
    .eq('id', meeting.id)
    .eq('user_id', userId)
    .maybeSingle();
  if (existingError) return NextResponse.json({ error: 'Could not check the time entry.' }, { status: 503 });
  if (existing && !isJobTimeTask(existing.original_input, meeting.id)) {
    return NextResponse.json({ error: 'Another task already uses this record id.' }, { status: 409 });
  }

  if (existing) {
    const { error: updateError } = await supabaseAdmin
      .from('tasks')
      .update({
        text: title,
        status: 'done',
        logged_mins: minutes,
        actual_mins: minutes,
        actual_source: 'measured',
        started_at: null,
        completed_at: endedAt,
        job_id: meeting.job_id,
      })
      .eq('id', meeting.id)
      .eq('user_id', userId);
    if (updateError) {
      return NextResponse.json({ error: 'The time could not be saved.' }, { status: 503 });
    }
  } else {
    const { error: insertError } = await supabaseAdmin.from('tasks').insert({
      id: meeting.id,
      user_id: userId,
      text: title,
      status: 'done',
      source: 'planned',
      estimate_mins: 0,
      logged_mins: minutes,
      actual_mins: minutes,
      // A direct answer from the person, not a value inferred by the app.
      actual_source: 'measured',
      started_at: null,
      completed_at: endedAt,
      due_today: false,
      surface_date: null,
      due_date: null,
      time_role: 'act',
      trigger_condition: null,
      location_text: meeting.location_text ?? null,
      lat: meeting.lat ?? null,
      lng: meeting.lng ?? null,
      requires_visit: null,
      drive_mins_to_next: 0,
      route_polyline: null,
      info: '',
      job_id: meeting.job_id,
      original_input: jobTimeMarker(meeting.id),
      created_via: 'manual',
    });
    if (insertError) {
      if (insertError.code === '23505') {
        return NextResponse.json({ error: 'This time entry already exists. Refresh and try again.' }, { status: 409 });
      }
      return NextResponse.json({ error: 'The time could not be saved: ' + insertError.message }, { status: 503 });
    }
  }

  const { data: task, error: taskError } = await supabaseAdmin
    .from('tasks')
    .select('id,job_id,status,actual_mins')
    .eq('id', meeting.id)
    .eq('user_id', userId)
    .maybeSingle();
  if (taskError || !task || task.status !== 'done' || task.actual_mins !== minutes) {
    return NextResponse.json({ error: 'The time could not be verified.' }, { status: 503 });
  }

  return NextResponse.json({ task, minutes, verified: true });
}
