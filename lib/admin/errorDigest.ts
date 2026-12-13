import type { ErrorDigestGroup } from '@/lib/email';

/**
 * Helpers for the error digest route. They live here, not in the route file,
 * because a Next.js route file may only export its handlers and config.
 */

export type DigestErrorRow = {
  route: string | null;
  message: string;
  created_at: string;
};

/** Two callers are allowed: the `secret` query, or Vercel's Bearer header. */
export function isDigestAuthorized(req: Request): boolean {
  const expectedSecret = process.env.CRON_CHECK_SECRET;
  const suppliedSecret = new URL(req.url).searchParams.get('secret');
  if (expectedSecret && suppliedSecret === expectedSecret) return true;

  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');
  return Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;
}

/** Count rows per route and message, most frequent first. */
export function groupErrors(rows: DigestErrorRow[]): ErrorDigestGroup[] {
  const groups = new Map<string, ErrorDigestGroup>();
  for (const row of rows) {
    const route = row.route || '';
    const key = `${route}\u0000${row.message}`;
    const group = groups.get(key);
    if (group) {
      group.count += 1;
    } else {
      groups.set(key, { route, message: row.message, count: 1 });
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.count - a.count ||
      a.route.localeCompare(b.route) ||
      a.message.localeCompare(b.message)
  );
}
