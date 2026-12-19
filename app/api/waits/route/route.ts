import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { WAIT_KINDS, WAIT_ROUTES, type WaitKind, type WaitRoute } from '@/lib/intelligence/waitingOn';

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

  const reset = body.route === null;
  const route = typeof body.route === 'string' && WAIT_ROUTES.includes(body.route as WaitRoute)
    ? body.route as WaitRoute
    : null;
  if (!reset && !route) {
    return NextResponse.json({ error: 'Choose email, task, phone call or meeting.' }, { status: 400 });
  }

  if (reset) {
    const { error } = await supabaseAdmin
      .from('wait_person_route_overrides')
      .delete()
      .eq('user_id', auth.userId)
      .eq('person_key', personKey)
      .eq('kind', kind);
    if (error) return NextResponse.json({ error: 'Could not reset this route.' }, { status: 503 });
    return NextResponse.json({ kind, personKey, route: null, overridden: false });
  }

  const personName = typeof body.personName === 'string' ? body.personName.trim() : '';
  if (!personName || personName.length > 200) {
    return NextResponse.json({ error: 'Say which person this route is for.' }, { status: 400 });
  }
  const { error } = await supabaseAdmin
    .from('wait_person_route_overrides')
    .upsert({
      user_id: auth.userId,
      person_key: personKey,
      person_name: personName,
      kind,
      route,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,person_key,kind' });
  if (error) return NextResponse.json({ error: 'Could not save this route.' }, { status: 503 });
  return NextResponse.json({ kind, personKey, personName, route, overridden: true });
}
