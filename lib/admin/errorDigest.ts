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

/**
 * Route name of the marker row that records a sent digest. The row is always
 * resolved, so it never shows as a new error and never enters a digest.
 */
export const DIGEST_SENT_ROUTE = 'check-error-digest:sent';

/**
 * PostgREST filter for error lists: keep rows without a route, and drop the
 * digest sent markers.
 */
export const NOT_DIGEST_MARKER_FILTER = `route.is.null,route.neq."${DIGEST_SENT_ROUTE}"`;

/** Two callers are allowed: the `secret` query, or Vercel's Bearer header. */
export function isDigestAuthorized(req: Request): boolean {
  const expectedSecret = process.env.CRON_CHECK_SECRET;
  const suppliedSecret = new URL(req.url).searchParams.get('secret');
  if (expectedSecret && suppliedSecret === expectedSecret) return true;

  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');
  return Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;
}

/**
 * True for a Vercel cron call. Vercel sends `vercel-cron/1.0` as the user
 * agent and an `x-vercel-cron-schedule` header. Anyone can fake these
 * headers, so the route also sends at most one email per UTC day.
 */
export function isCronRequest(req: Request): boolean {
  return (
    req.headers.get('x-vercel-cron-schedule') !== null ||
    (req.headers.get('user-agent') ?? '').startsWith('vercel-cron/')
  );
}

/** Start of the current UTC day, as an ISO string. */
export function utcDayStart(now: Date = new Date()): string {
  const start = new Date(now.getTime());
  start.setUTCHours(0, 0, 0, 0);
  return start.toISOString();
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
