import crypto from 'node:crypto';
import type { NotificationKind } from './types';

export interface NotificationActionPayload {
  /** User id owning the item. */
  u: string;
  /** Dedupe key of the notification. */
  k: string;
  kind: NotificationKind;
  /** Task, meeting or offer entity id. */
  eid: string;
  /** Expiry, unix seconds. */
  exp: number;
}

const TOKEN_TTL_SECONDS = 24 * 60 * 60;

/**
 * Secret used to sign notification action tokens. Reuses the cron secret
 * when no dedicated secret is configured, so the feature works without new
 * environment variables. Returns null when neither is set.
 */
export function getActionSecret(): string | null {
  const secret =
    process.env.NOTIFICATION_ACTION_SECRET?.trim() ||
    process.env.CRON_CHECK_SECRET?.trim();
  return secret && secret.length > 0 ? secret : null;
}

function sign(payloadB64: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function signNotificationActionToken(
  payload: Omit<NotificationActionPayload, 'exp'>,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  ttlSeconds: number = TOKEN_TTL_SECONDS
): string {
  const full: NotificationActionPayload = {
    ...payload,
    exp: nowSeconds + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

/** Returns the payload for a valid, unexpired token, otherwise null. */
export function verifyNotificationActionToken(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): NotificationActionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const body = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!body || !signature) return null;
  const expected = sign(body, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let parsed: NotificationActionPayload;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (
    !parsed ||
    typeof parsed.u !== 'string' || !parsed.u ||
    typeof parsed.k !== 'string' || !parsed.k ||
    typeof parsed.eid !== 'string' || !parsed.eid ||
    typeof parsed.exp !== 'number' ||
    (parsed.kind !== 'task' && parsed.kind !== 'meeting' && parsed.kind !== 'incoming' && parsed.kind !== 'daily_plan')
  ) {
    return null;
  }
  if (parsed.exp <= nowSeconds) return null;
  return parsed;
}
