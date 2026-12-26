import { describe, expect, it } from 'vitest';
import {
  signNotificationActionToken,
  verifyNotificationActionToken,
} from '../actionToken';

const SECRET = 'test-notification-secret';
const NOW = 1_800_000_000;

describe('notification action tokens', () => {
  it('signs and verifies a task payload', () => {
    const token = signNotificationActionToken(
      { u: 'user-1', k: 'task:t1:2026-12-26', kind: 'task', eid: 't1' },
      SECRET,
      NOW
    );
    const verified = verifyNotificationActionToken(token, SECRET, NOW + 60);
    expect(verified).toEqual({
      u: 'user-1',
      k: 'task:t1:2026-12-26',
      kind: 'task',
      eid: 't1',
      exp: NOW + 24 * 60 * 60,
    });
  });

  it('rejects a wrong secret, a tampered body and an expired token', () => {
    const token = signNotificationActionToken(
      { u: 'user-1', k: 'task:t1:2026-12-26', kind: 'task', eid: 't1' },
      SECRET,
      NOW
    );
    expect(verifyNotificationActionToken(token, 'other-secret', NOW)).toBeNull();

    const [body, sig] = token.split('.');
    const tampered = Buffer.from(
      JSON.stringify({ u: 'user-2', k: 'task:t1:2026-12-26', kind: 'task', eid: 't1', exp: NOW + 999 })
    ).toString('base64url');
    expect(verifyNotificationActionToken(`${tampered}.${sig}`, SECRET, NOW)).toBeNull();
    expect(verifyNotificationActionToken(`${body}.AAAA`, SECRET, NOW)).toBeNull();

    expect(verifyNotificationActionToken(token, SECRET, NOW + 24 * 60 * 60 + 1)).toBeNull();
  });

  it('rejects malformed tokens', () => {
    expect(verifyNotificationActionToken('', SECRET, NOW)).toBeNull();
    expect(verifyNotificationActionToken('no-dot', SECRET, NOW)).toBeNull();
    expect(verifyNotificationActionToken('a.b.c', SECRET, NOW)).toBeNull();
    const badBody = Buffer.from(JSON.stringify({ u: 'u', k: 'k', kind: 'nope', eid: 'e', exp: NOW + 10 }))
      .toString('base64url');
    expect(verifyNotificationActionToken(`${badBody}.sig`, SECRET, NOW)).toBeNull();
  });
});
