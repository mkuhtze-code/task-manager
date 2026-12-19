import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { WAIT_KINDS, type WaitKind } from '@/lib/intelligence/waitingOn';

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

  const personScoped = body.personKey != null && body.personKey !== '';
  if (personScoped && (typeof body.personKey !== 'string' || body.personKey.trim().length < 1 || body.personKey.trim().length > 300)) {
    return NextResponse.json({ error: 'Choose a valid person.' }, { status: 400 });
  }
  const personKey = personScoped ? String(body.personKey).trim() : null;
  const reset = body.normalDays === null;
  const normalDays = body.normalDays;
  if (!reset && (typeof normalDays !== 'number' || !Number.isInteger(normalDays) || normalDays < 1 || normalDays > 365)) {
    return NextResponse.json({ error: 'Normal days must be a whole number from 1 to 365.' }, { status: 400 });
  }

  if (personKey) {
    if (reset) {
      const { error } = await supabaseAdmin
        .from('wait_person_timing_overrides')
        .delete()
        .eq('user_id', auth.userId)
        .eq('person_key', personKey)
        .eq('kind', kind);
      if (error) return NextResponse.json({ error: 'Could not reset this time.' }, { status: 503 });
      return NextResponse.json({ kind, personKey, normalDays: null, overridden: false });
    }
    const personName = typeof body.personName === 'string' ? body.personName.trim() : '';
    if (!personName || personName.length > 200) {
      return NextResponse.json({ error: 'Say which person this time is for.' }, { status: 400 });
    }
    const { error } = await supabaseAdmin
      .from('wait_person_timing_overrides')
      .upsert({
        user_id: auth.userId,
        person_key: personKey,
        person_name: personName,
        kind,
        normal_days: normalDays,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,person_key,kind' });
    if (error) return NextResponse.json({ error: 'Could not save this time.' }, { status: 503 });
    return NextResponse.json({ kind, personKey, personName, normalDays, overridden: true });
  }

  if (reset) {
    const { error } = await supabaseAdmin
      .from('wait_timing_overrides')
      .delete()
      .eq('user_id', auth.userId)
      .eq('kind', kind);
    if (error) return NextResponse.json({ error: 'Could not reset this time.' }, { status: 503 });
    return NextResponse.json({ kind, normalDays: null, overridden: false });
  }

  const { error } = await supabaseAdmin
    .from('wait_timing_overrides')
    .upsert({
      user_id: auth.userId,
      kind,
      normal_days: normalDays,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,kind' });
  if (error) return NextResponse.json({ error: 'Could not save this time.' }, { status: 503 });
  return NextResponse.json({ kind, normalDays, overridden: true });
}
