import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { loadEntitlementsForUser } from '@/lib/billing/serverEntitlements';

export const runtime = 'nodejs';

/**
 * Tells the signed-in user whether the server considers them the owner.
 * Ownership comes from public.admins.role = 'owner' (service role) plus the
 * server-only env fallback in loadEntitlementsForUser. Never from the client.
 */
export async function GET(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ent = await loadEntitlementsForUser(auth.userId);
  return NextResponse.json({ isOwner: ent.isOwner });
}
