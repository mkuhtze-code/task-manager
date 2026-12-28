/**
 * Owner billing bypass.
 *
 * Ownership lives in public.admins.role = 'owner'. This helper is only a
 * break-glass fallback for the server, keyed by a server-only environment
 * variable. It never uses an email address and never ships an identity in a
 * client bundle (DOKKIT_OWNER_USER_ID is not a NEXT_PUBLIC_ variable).
 */
export function isOwnerAccount(input: { userId?: string | null }): boolean {
  const ownerId = (process.env.DOKKIT_OWNER_USER_ID || '').trim().toLowerCase();
  if (!ownerId || !input.userId) return false;
  return input.userId.trim().toLowerCase() === ownerId;
}
