import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';

export const runtime = 'nodejs';

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Create a trip and all of its calendar days atomically. The request key makes
 * retries safe if an MCP client times out after the server commits.
 */
export async function POST(request: NextRequest) {
  const machineAuth = await authenticateClaudeRequest(request, 'travel:manage');
  const auth = machineAuth.ok
    ? { ok: true as const, userId: machineAuth.userId }
    : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const gate = await assertCanUseFeature(auth.userId, 'travel');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  let body: {
    requestId?: unknown;
    name?: unknown;
    startDate?: unknown;
    endDate?: unknown;
    intent?: unknown;
  } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const requestId = typeof body.requestId === 'string' ? body.requestId : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return NextResponse.json({ error: 'A valid UUID requestId is required for safe retries.' }, { status: 400 });
  }
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 200) : '';
  if (!name) return NextResponse.json({ error: 'A trip name is required.' }, { status: 400 });
  if (!validDate(body.startDate) || !validDate(body.endDate) || body.endDate < body.startDate) {
    return NextResponse.json({ error: 'Provide a valid inclusive startDate and endDate.' }, { status: 400 });
  }
  const start = new Date(body.startDate + 'T00:00:00.000Z');
  const end = new Date(body.endDate + 'T00:00:00.000Z');
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  if (days > 366) return NextResponse.json({ error: 'A trip cannot exceed 366 calendar days.' }, { status: 400 });
  const intent = body.intent === undefined ? 'work' : body.intent;
  if (intent !== 'work' && intent !== 'personal') {
    return NextResponse.json({ error: 'intent must be work or personal.' }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin.rpc('create_trip_with_days', {
    p_user_id: auth.userId,
    p_request_id: requestId,
    p_name: name,
    p_start_date: body.startDate,
    p_end_date: body.endDate,
    p_intent: intent,
  });

  if (error || !data) {
    console.error('[api/trips] atomic create failed', error?.message);
    return NextResponse.json({ error: 'Could not create the trip and its days.' }, { status: 500 });
  }

  return NextResponse.json({ trip: data }, { status: data.alreadyExisted ? 200 : 201 });
}
