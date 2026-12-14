import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseMeetings } from '@/lib/billing/serverEntitlements';
import {
  cleanContactEmail,
  cleanContactName,
  cleanContactPhone,
  contactKey,
} from '@/lib/meetings/contact';

export const runtime = 'nodejs';

type Context = { params: { meetingId: string } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ContactRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
};

async function listContacts(userId: string) {
  return supabaseAdmin
    .from('contacts')
    .select('id,name,phone,email')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
}

/**
 * Put a client on one commitment.
 *
 * A client has one row. The same name in another capitalisation finds that row,
 * and a blank phone or email is filled from this answer. A stored value is
 * never overwritten here; the name is the identity. The meeting then links to
 * the row, so jobs and the later summary email can use the same client.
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

  const name = cleanContactName(body.name);
  if (!name) return NextResponse.json({ error: 'A client name is required.' }, { status: 400 });

  const rawPhone = body.phone ?? '';
  if (typeof rawPhone !== 'string') return NextResponse.json({ error: 'phone must be text.' }, { status: 400 });
  const phone = cleanContactPhone(rawPhone);
  if (!phone && rawPhone.trim()) {
    return NextResponse.json({ error: 'Phone needs a number with at least five digits.' }, { status: 400 });
  }

  const rawEmail = body.email ?? '';
  if (typeof rawEmail !== 'string') return NextResponse.json({ error: 'email must be text.' }, { status: 400 });
  const email = cleanContactEmail(rawEmail);
  if (!email && rawEmail.trim()) {
    return NextResponse.json({ error: 'Email must look like name@example.com.' }, { status: 400 });
  }

  const { data: meeting, error: meetingError } = await supabaseAdmin
    .from('meetings')
    .select('id,contact_id')
    .eq('id', params.meetingId)
    .eq('user_id', userId)
    .maybeSingle();
  if (meetingError) return NextResponse.json({ error: 'Could not load the commitment.' }, { status: 503 });
  if (!meeting) return NextResponse.json({ error: 'Meeting not found.' }, { status: 404 });

  const { data: rows, error: listError } = await listContacts(userId);
  if (listError) return NextResponse.json({ error: 'Could not check your clients.' }, { status: 503 });

  const key = contactKey(name);
  let contact =
    ((rows as ContactRow[] | null) ?? []).find((row) => contactKey(row.name) === key) ?? null;

  if (!contact) {
    const { data: inserted, error: insertError } = await supabaseAdmin
      .from('contacts')
      .insert({ user_id: userId, name, phone, email })
      .select('id,name,phone,email')
      .single();
    if (insertError) {
      if (insertError.code !== '23505') {
        return NextResponse.json({ error: 'The client could not be saved.' }, { status: 503 });
      }
      const { data: again, error: againError } = await listContacts(userId);
      if (againError) return NextResponse.json({ error: 'The client could not be verified.' }, { status: 503 });
      contact =
        ((again as ContactRow[] | null) ?? []).find((row) => contactKey(row.name) === key) ?? null;
      if (!contact) return NextResponse.json({ error: 'The client could not be verified.' }, { status: 503 });
    } else {
      contact = inserted as ContactRow;
    }
  } else if ((!contact.phone && phone) || (!contact.email && email)) {
    const patch = {
      phone: contact.phone || phone,
      email: contact.email || email,
      updated_at: new Date().toISOString(),
    };
    const { error: updateError } = await supabaseAdmin
      .from('contacts')
      .update(patch)
      .eq('id', contact.id)
      .eq('user_id', userId);
    if (updateError) {
      return NextResponse.json({ error: 'The client details could not be saved.' }, { status: 503 });
    }
    contact = { ...contact, phone: patch.phone, email: patch.email };
  }

  if (meeting.contact_id !== contact.id) {
    const { error: linkError } = await supabaseAdmin
      .from('meetings')
      .update({ contact_id: contact.id, updated_at: new Date().toISOString() })
      .eq('id', params.meetingId)
      .eq('user_id', userId);
    if (linkError) {
      return NextResponse.json(
        { error: 'The client was saved, but the meeting could not be linked.' },
        { status: 503 }
      );
    }
  }

  const [{ data: savedRows, error: savedRowsError }, { data: savedMeeting, error: savedMeetingError }] =
    await Promise.all([listContacts(userId), supabaseAdmin
      .from('meetings')
      .select('id,contact_id')
      .eq('id', params.meetingId)
      .eq('user_id', userId)
      .maybeSingle()]);

  const savedContact =
    ((savedRows as ContactRow[] | null) ?? []).find((row) => contactKey(row.name) === key) ?? null;

  if (
    savedMeetingError ||
    savedRowsError ||
    !savedContact ||
    !savedMeeting ||
    savedMeeting.contact_id !== savedContact.id
  ) {
    return NextResponse.json({ error: 'The client could not be verified.' }, { status: 503 });
  }

  return NextResponse.json({
    contact: savedContact,
    meeting: { id: savedMeeting.id, contact_id: savedMeeting.contact_id },
    verified: true,
  });
}
