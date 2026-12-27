// Admin role and permission rules. Pure functions shared by API routes and
// tests. The UI uses the same table to hide controls, but every API route
// checks permissions on the server; hiding a control is never the boundary.

export type AdminRole = 'owner' | 'admin' | 'support';
export type UserRole = AdminRole | 'user';
export type AdminPermission =
  | 'view'
  | 'users.export'
  | 'users.signin_link'
  | 'users.write'
  | 'users.delete'
  | 'teams.write'
  | 'credits.write'
  | 'announcements.write'
  | 'plans.write'
  | 'settings.write'
  | 'flags.write'
  | 'roles.write';

export const ADMIN_ROLES: AdminRole[] = ['owner', 'admin', 'support'];
export const USER_ROLES: UserRole[] = ['user', 'support', 'admin', 'owner'];

const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  support: ['view'],
  admin: [
    'view',
    'users.write',
    'users.delete',
    'teams.write',
    'credits.write',
    'announcements.write',
  ],
  owner: [
    'view',
    'users.export',
    'users.signin_link',
    'users.write',
    'users.delete',
    'teams.write',
    'credits.write',
    'announcements.write',
    'plans.write',
    'settings.write',
    'flags.write',
    'roles.write',
  ],
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ADMIN_ROLES as string[]).includes(value);
}

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as string[]).includes(value);
}

export function hasPermission(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function roleLabel(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'admin':
      return 'Admin';
    case 'support':
      return 'Support';
    default:
      return 'User';
  }
}

/** An admin cannot delete, suspend or demote themselves. */
export function isSelfTarget(actorId: string, targetId: string): boolean {
  return actorId === targetId;
}

/** Only the owner can suspend or reactivate another admin or the owner. */
export function canChangeAccountStatus(actorRole: AdminRole, targetRole: UserRole): boolean {
  if (targetRole === 'owner' || targetRole === 'admin') return actorRole === 'owner';
  return true;
}

/** Only the owner may mint a sign-in link for another account. */
export function canMintSignInLink(role: AdminRole): boolean {
  return role === 'owner';
}

/** The last owner cannot be removed or demoted. */
export function wouldRemoveLastOwner(input: {
  targetIsOwner: boolean;
  ownerCount: number;
  nextIsOwner: boolean;
}): boolean {
  if (!input.targetIsOwner || input.nextIsOwner) return false;
  return input.ownerCount <= 1;
}
