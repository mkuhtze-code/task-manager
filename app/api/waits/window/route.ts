import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { WAIT_KINDS, WAIT_WINDOW_SLOTS, type WaitKind, type WaitWindowSlot } from '@/lib/intelligence/waitingOn';

export const runtime = 'nodejs';

export async function PATCH(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const kind = typeof body.kind === 'string' && WAIT_KINDS.includes(body.kind as WaitKind)
    ? body.kind as WaitKind
    : null;
  if (!kind) return NextResponse.json({ error: 'Choose a wait type.' }, { status: 400 });

  const personKey = typeof body.personKey === 'string' ? body.personKey.trim() : '';
  if (!personKey || personKey.length > 300) {
    return NextResponse.json({ error: 'Choose a valid person.' }, { status: 400 });
  }

  const reset = body.slot === null;
  const slot = typeof body.slot === 'string' && WAIT_WINDOW_SLOTS.includes(body.slot as WaitWindowSlot)
    ? body.slot as WaitWindowSlot
    : null;
  if (!reset && !slot) {
    return NextResponse.json({ error: 'Choose morning, afternoon, evening or night.' }, { status: 400 });
  }

  if (reset) {
    const { error } = await supabaseAdmin
      .from('wait_person_window_overrides')
      .delete()
      .eq('user_id', auth.userId)
      .eq('person_key', personKey)
      .eq('kind', kind);
    if (error) return NextResponse.json({ error: 'Could not reset this window.' }, { status: 503 });
    return NextResponse.json({ kind, personKey, slot: null, weekday: null, overridden: false });
  }

  const weekday = body.weekday === null || body.weekday === undefined
    ? null
    : typeof body.weekday === 'number' && Number.isInteger(body.weekday) && body.weekday >= 0 && body.weekday <= 6
      ? body.weekday
      : NaN;
  if (weekday != null && Number.isNaN(weekday)) {
    return NextResponse.json({ error: 'Choose a valid day of the week.' }, { status: 400 });
  }

  const personName = typeof body.personName === 'string' ? body.personName.trim() : '';
  if (!personName || personName.length > 200) {
    return NextResponse.json({ error: 'Say which person this window is for.' }, { status: 400 });
  }
  const { error } = await supabaseAdmin
    .from('wait_person_window_overrides')
    .upsert({
      user_id: auth.userId,
      person_key: personKey,
      person_name: personName,
      kind,
      weekday,
      slot,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,person_key,kind' });
  if (error) return NextResponse.json({ error: 'Could not save this window.' }, { status: 503 });
  return NextResponse.json({ kind, personKey, personName, weekday, slot, overridden: true });
}
