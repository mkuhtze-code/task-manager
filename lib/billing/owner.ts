/**
 * Owner account bypass.
 *
 * The Dokkit owner keeps full access forever, even when the billing gate is
 * on and the subscription has never been created. This is checked by user id
 * and by email so a session that only carries one of them still works.
 */
export const OWNER_USER_ID = '08939142-f781-44d6-833c-6d1a4f21774d';
export const OWNER_EMAIL = 'mkuhtze@gmail.com';

export function isOwnerAccount(input: {
  userId?: string | null;
  email?: string | null;
}): boolean {
  if (input.userId && input.userId.trim().toLowerCase() === OWNER_USER_ID) {
    return true;
  }
  if (input.email && input.email.trim().toLowerCase() === OWNER_EMAIL) {
    return true;
  }
  return false;
}
