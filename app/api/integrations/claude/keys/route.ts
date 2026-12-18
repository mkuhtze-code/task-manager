import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { hashIntegrationToken } from '@/lib/claudeAuth';

export const runtime = 'nodejs';

/** Create/list/revoke user-scoped Claude credentials. The raw token is returned once. */
export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await supabaseAdmin
    .from('integration_tokens')
    .select('id,name,scopes,created_at,last_used_at,expires_at,revoked_at')
    .eq('user_id', auth.userId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[claude-keys] list failed', error.message);
    return NextResponse.json({ error: 'Could not load integration keys.' }, { status: 500 });
  }
  return NextResponse.json({ keys: data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: { name?: unknown; expiresInDays?: unknown; allowTaskDelete?: unknown } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : 'Claude';
  const expiresInDays = body.expiresInDays === undefined ? 365 :
    typeof body.expiresInDays === 'number' && Number.isInteger(body.expiresInDays) &&
    body.expiresInDays >= 1 && body.expiresInDays <= 365 ? body.expiresInDays : null;
  if (!name || expiresInDays === null) {
    return NextResponse.json({ error: 'Provide a key name and an expiry between 1 and 365 days.' }, { status: 400 });
  }
  if (body.allowTaskDelete !== undefined && typeof body.allowTaskDelete !== 'boolean') {
    return NextResponse.json({ error: 'allowTaskDelete must be true or false.' }, { status: 400 });
  }
  const allowTaskDelete = body.allowTaskDelete === true;

  const token = 'dkt_live_' + randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + expiresInDays * 86400000).toISOString();
  const { data, error } = await supabaseAdmin
    .from('integration_tokens')
    .insert({
      user_id: auth.userId,
      name,
      token_hash: hashIntegrationToken(token),
      scopes: ['today:read', 'tasks:read', 'tasks:manage', ...(allowTaskDelete ? ['tasks:delete'] : []), 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'],
      expires_at: expiresAt,
    })
    .select('id,name,scopes,created_at,expires_at')
    .single();

  if (error || !data) {
    console.error('[claude-keys] create failed', error?.message);
    return NextResponse.json({ error: 'Could not create the integration key.' }, { status: 500 });
  }
  return NextResponse.json({
    key: data,
    token,
    warning: 'Copy this token now. Dokkit stores only its hash and cannot show it again.',
  }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: { id?: unknown } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (typeof body.id !== 'string' || !body.id.trim()) {
    return NextResponse.json({ error: 'A key id is required.' }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from('integration_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', body.id)
    .eq('user_id', auth.userId)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[claude-keys] revoke failed', error.message);
    return NextResponse.json({ error: 'Could not revoke the integration key.' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: 'Active key not found.' }, { status: 404 });
  return NextResponse.json({ revoked: true, id: data.id });
}
