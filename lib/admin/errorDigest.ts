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
 * Cron authorization: Authorization: Bearer <CRON_SECRET or CRON_CHECK_SECRET>.
 * Header-only, fail closed. Query secrets and spoofable Vercel header/UA
 * fallbacks are deliberately not accepted.
 */
export function isCronAuthorized(req: Request): boolean {
  const authHeader = req.headers.get('authorization') ?? '';
  for (const secret of [process.env.CRON_SECRET, process.env.CRON_CHECK_SECRET]) {
    if (secret && authHeader === `Bearer ${secret}`) return true;
  }
  return false;
}

/** Digest route helper: same header-only Bearer rule as every other cron route. */
export function isDigestAuthorized(req: Request): boolean {
  return isCronAuthorized(req);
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
