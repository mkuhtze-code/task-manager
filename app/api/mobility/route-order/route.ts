import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';

export const runtime = 'nodejs';
function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function validOrder(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 6 &&
    value.every((id) => typeof id === 'string' && /^(task|meeting|job):[a-zA-Z0-9_-]{1,100}$/.test(id)) &&
    new Set(value).size === value.length;
}
export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const date = request.nextUrl.searchParams.get('date');
  if (!validDate(date)) return NextResponse.json({ error: 'date must be YYYY-MM-DD.' }, { status: 400 });
  const { data, error } = await supabaseAdmin.from('user_settings')
    .select('daily_mobility_route_orders').eq('user_id', auth.userId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not read the saved route order.' }, { status: 503 });
  const orders = data?.daily_mobility_route_orders;
  const order = orders && typeof orders === 'object' && !Array.isArray(orders) ? (orders as Record<string, unknown>)[date] : null;
  return NextResponse.json({ date, stopIds: validOrder(order) ? order : [], persisted: true },
    { headers: { 'Cache-Control': 'private, no-store' } });
}
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:mobility-route-order`);
  if (!allowed) return NextResponse.json({ error: 'Too many route-order changes. Try again shortly.' }, { status: 429 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.date !== 'string' || !validDate(body.date) || !validOrder(body.stopIds)) {
    return NextResponse.json({ error: 'A valid date and up to six unique task, meeting or job stop IDs are required.' }, { status: 400 });
  }
  const { data, error: readError } = await supabaseAdmin.from('user_settings')
    .select('daily_mobility_route_orders').eq('user_id', auth.userId).maybeSingle();
  if (readError) return NextResponse.json({ error: 'Could not read the saved route order.' }, { status: 503 });
  const current = data?.daily_mobility_route_orders;
  const orders: Record<string, string[]> = current && typeof current === 'object' && !Array.isArray(current)
    ? { ...(current as Record<string, string[]>) } : {};
  if (body.stopIds.length) orders[body.date] = body.stopIds;
  else delete orders[body.date];
  const { error: saveError } = await supabaseAdmin.from('user_settings')
    .upsert({ user_id: auth.userId, daily_mobility_route_orders: orders }, { onConflict: 'user_id' });
  if (saveError) return NextResponse.json({ error: 'Could not save the route order.' }, { status: 503 });
  return NextResponse.json({ ok: true, date: body.date, stopIds: body.stopIds, persisted: true },
    { headers: { 'Cache-Control': 'private, no-store' } });
}
