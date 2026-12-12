
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

// One shared limiter: 20 requests per 60 seconds per key. Generous enough
// for normal use (including a buggy client accidentally double-firing),
// tight enough to blunt actual abuse or a leaked token being hammered.
// Tune per-route later if a specific endpoint needs to be stricter.
//
// Policy: every endpoint that calls checkRateLimit enforces authentication
// and authorization independently (verifyUser / admin checks / cron
// secret). The limiter is anti-abuse cost control, never an authorization
// boundary, so it deliberately fails OPEN when Upstash is unavailable —
// a missing configuration or a Redis outage degrades abuse protection,
// it must not take signups, route calculation, notifications or error
// logging down with an opaque 500. Failures are logged either way.

const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

let warnedUnconfigured = false;

function createLimiter(tokens: number): Ratelimit | null {
  return redisUrl && redisToken
    ? new Ratelimit({
        redis: new Redis({ url: redisUrl, token: redisToken }),
        limiter: Ratelimit.slidingWindow(tokens, '60 s'),
        analytics: true,
      })
    : null;
}

export const ratelimit = createLimiter(20);

// Invites send mail from our domain, so they get a tighter allowance than the
// shared limiter. Same fail-open policy: configuration is not authorization.
const strictRatelimit = createLimiter(5);

/** Which allowance a route asks for. `normal` is the shared 20/minute limit. */
export type RateLimitKind = 'normal' | 'strict';

export async function checkRateLimit(
  key: string,
  kind: RateLimitKind = 'normal'
): Promise<{ allowed: boolean; remaining: number }> {
  const limiter = kind === 'strict' ? strictRatelimit : ratelimit;
  if (!limiter) {
    if (!warnedUnconfigured) {
      console.error(
        'Rate limiting is disabled: UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not configured. Failing open.'
      );
      warnedUnconfigured = true;
    }
    return { allowed: true, remaining: 0 };
  }

  try {
    const { success, remaining } = await limiter.limit(key);
    return { allowed: success, remaining };
  } catch (err) {
    console.error(`Rate limiter unavailable for "${key}", failing open:`, err);
    return { allowed: true, remaining: 0 };
  }
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'unknown';
}
