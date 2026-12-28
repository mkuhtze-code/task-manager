import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { hasPermission, isAdminRole, type AdminPermission, type AdminRole } from '@/lib/admin/permissions';

export type AdminAccess =
  | { ok: true; userId: string; email: string | null; role: AdminRole }
  | { ok: false; response: NextResponse };

/**
 * Shared Admin API boundary:
 *  1. Valid session + active account (verifyUser)
 *  2. Per-admin rate limit (anti-abuse; fails open if Redis missing)
 *  3. Membership of public.admins and optional role permission check
 *
 * UI gates are never security controls — every /api/admin route must call this.
 */
export async function requireAdmin(req: Request, permission?: AdminPermission): Promise<AdminAccess> {
  const auth = await verifyUser(req);
  if (!auth.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: auth.error }, { status: auth.status }),
    };
  }

  const rate = await checkRateLimit(`admin:${auth.userId}`);
  if (!rate.allowed) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 }),
    };
  }

  const { data: adminRow, error: adminError } = await supabaseAdmin
    .from('admins')
    .select('user_id, role')
    .eq('user_id', auth.userId)
    .maybeSingle();

  if (adminError) {
    // Before the role migration has run the column does not exist. Fail safe:
    // treat legacy admin rows as the least-privileged role until the migration
    // is applied, so a missing column never widens access.
    const { data: legacyRow } = await supabaseAdmin
      .from('admins')
      .select('user_id')
      .eq('user_id', auth.userId)
      .maybeSingle();
    if (!legacyRow) {
      return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
    const role: AdminRole = 'support';
    if (permission && !hasPermission(role, permission)) {
      return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
    return { ok: true, userId: auth.userId, email: auth.email, role };
  }

  if (!adminRow) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    };
  }

  const rawRole = (adminRow as { role?: unknown }).role;
  const role: AdminRole = isAdminRole(rawRole) ? rawRole : 'support';

  if (permission && !hasPermission(role, permission)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Your admin role cannot do this.' }, { status: 403 }),
    };
  }

  return { ok: true, userId: auth.userId, email: auth.email, role };
}
