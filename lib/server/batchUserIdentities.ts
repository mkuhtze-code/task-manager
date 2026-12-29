import type { SupabaseClient } from '@supabase/supabase-js';

export interface BatchUserIdentity {
  userId: string;
  email: string | null;
  displayName: string | null;
}

/**
 * Reads names and emails for a set of user ids with as few Admin auth calls
 * as possible. Production uses one paged listUsers call and only falls back to
 * per-id getUserById for ids the list did not carry. Test doubles that expose
 * only getUserById keep the old per-id path.
 */
export async function batchUserIdentities(
  admin: SupabaseClient,
  userIds: string[]
): Promise<BatchUserIdentity[]> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return [];

  const found = new Map<string, BatchUserIdentity>();
  const adminAuth = (admin as any).auth?.admin;
  if (!adminAuth) {
    return ids.map((userId) => ({ userId, email: null, displayName: null }));
  }

  if (typeof adminAuth.listUsers === 'function') {
    try {
      const wanted = new Set(ids);
      let page = 1;
      for (;;) {
        const { data, error } = await adminAuth.listUsers({ page, perPage: 1000 });
        if (error) break;
        const users = Array.isArray(data?.users) ? data.users : [];
        for (const user of users) {
          if (!user || !wanted.has(user.id)) continue;
          const metadata = user.user_metadata as Record<string, unknown> | null;
          const rawName =
            typeof metadata?.full_name === 'string'
              ? metadata.full_name
              : typeof metadata?.name === 'string'
                ? metadata.name
                : null;
          found.set(user.id, {
            userId: user.id,
            email: typeof user.email === 'string' ? user.email : null,
            displayName: rawName?.trim() || null,
          });
          wanted.delete(user.id);
        }
        if (wanted.size === 0) break;
        const nextPage = data?.nextPage;
        if (!nextPage || nextPage === page) break;
        page = nextPage;
      }
    } catch {
      // Fall through to per-id reads for anything still missing.
    }
  }

  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) {
    if (typeof adminAuth.getUserById !== 'function') {
      for (const userId of missing) {
        found.set(userId, { userId, email: null, displayName: null });
      }
    } else {
      await Promise.all(
        missing.map(async (userId) => {
          try {
            const { data, error } = await adminAuth.getUserById(userId);
            if (error || !data?.user) {
              found.set(userId, { userId, email: null, displayName: null });
              return;
            }
            const user = data.user;
            const metadata = user.user_metadata as Record<string, unknown> | null;
            const rawName =
              typeof metadata?.full_name === 'string'
                ? metadata.full_name
                : typeof metadata?.name === 'string'
                  ? metadata.name
                  : null;
            found.set(userId, {
              userId,
              email: typeof user.email === 'string' ? user.email : null,
              displayName: rawName?.trim() || null,
            });
          } catch {
            found.set(userId, { userId, email: null, displayName: null });
          }
        })
      );
    }
  }

  return ids.map((userId) => found.get(userId) ?? { userId, email: null, displayName: null });
}
