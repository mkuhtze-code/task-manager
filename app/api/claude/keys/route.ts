import { randomBytes, createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { checkRateLimit } from '@/lib/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_SCOPES = ['read:day', 'read:jobs', 'write:proposals', 'write:commit'] as const;

export async function GET(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { data, error } = await supabaseAdmin
    .from('claude_api_keys')
    .select('id, label, scopes, created_at, last_used_at, revoked_at')
    .eq('user_id', auth.userId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: 'Could not load Claude credentials' }, { status: 503 });
  return NextResponse.json({ keys: data ?? [] });
}

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const limit = await checkRateLimit('user:' + auth.userId + ':claude-key-create');
  if (!limit.allowed) return NextResponse.json({ error: 'Too many credential requests. Try again shortly.' }, { status: 429 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
  if (!label) return NextResponse.json({ error: 'A credential label is required' }, { status: 400 });
  const requested = Array.isArray(body.scopes) ? body.scopes : ['read:day', 'read:jobs'];
  const scopes = [...new Set(requested.filter((scope): scope is string =>
    typeof scope === 'string' && (ALLOWED_SCOPES as readonly string[]).includes(scope)
  ))];
  if (scopes.length === 0) return NextResponse.json({ error: 'Select at least one valid scope' }, { status: 400 });
  if (scopes.includes('write:commit') && !scopes.includes('write:proposals')) {
    return NextResponse.json({ error: 'Write access requires proposal access' }, { status: 400 });
  }

  const token = 'dkc_' + randomBytes(32).toString('base64url');
  const keyHash = createHash('sha256').update(token).digest('hex');
  const { data, error } = await supabaseAdmin
    .from('claude_api_keys')
    .insert({ user_id: auth.userId, label, key_hash: keyHash, scopes })
    .select('id, label, scopes, created_at')
    .single();
  if (error || !data) {
    console.error('[claude-api] key create failed', error?.message);
    return NextResponse.json({ error: 'Could not create Claude credential' }, { status: 503 });
  }
  await supabaseAdmin.from('claude_api_audit').insert({
    user_id: auth.userId,
    api_key_id: data.id,
    action: 'credential.created',
    details: { scopes, label },
  });
  // The raw token is returned once. Only its SHA-256 hash is stored.
  return NextResponse.json({ key: data, token }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const keyId = typeof body.keyId === 'string' ? body.keyId : '';
  if (!/^[0-9a-f-]{36}$/i.test(keyId)) return NextResponse.json({ error: 'Invalid credential ID' }, { status: 400 });
  const { data, error } = await supabaseAdmin
    .from('claude_api_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', keyId)
    .eq('user_id', auth.userId)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not revoke credential' }, { status: 503 });
  if (!data) return NextResponse.json({ error: 'Credential not found or already revoked' }, { status: 404 });
  await supabaseAdmin.from('claude_api_audit').insert({
    user_id: auth.userId,
    api_key_id: keyId,
    action: 'credential.revoked',
    details: {},
  });
  return NextResponse.json({ ok: true });
}
