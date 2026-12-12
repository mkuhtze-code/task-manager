import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Source checks for the atomic accept function. The real behaviour is proved
 * on PostgreSQL by scripts/test-team-accept-atomic.mjs.
 */

const migration = readFileSync(
  'supabase/migrations/20261213120000_team_accept_invite_atomic.sql',
  'utf8'
);

function functionBody(): string {
  const start = migration.indexOf(
    'create or replace function public.accept_team_invite'
  );
  expect(start).toBeGreaterThanOrEqual(0);
  return migration.slice(start, migration.indexOf('$$;', start) + 3);
}

describe('atomic accept migration', () => {
  it('locks the team row before it counts seats or writes', () => {
    const body = functionBody();
    const lock = body.indexOf('for update');
    const count = body.indexOf('count(*)');
    const update = body.indexOf('update public.team_members');

    expect(body).toMatch(/where t\.id = p_team_id\s+for update/i);
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(count).toBeGreaterThan(lock);
    expect(update).toBeGreaterThan(count);
  });

  it('counts active rows and adds an owner with no active row', () => {
    const body = functionBody();
    expect(body).toMatch(/where m\.team_id = p_team_id\s+and m\.status = 'active'/i);
    expect(body).toMatch(/m\.user_id = v_owner_id\s+and m\.status = 'active'/i);
    expect(body).toMatch(/v_active := v_active \+ 1/i);
  });

  it('checks the seat limit before it activates the invite', () => {
    const body = functionBody();
    const limit = body.indexOf('v_active >= p_max_seats');
    const update = body.indexOf('update public.team_members');

    expect(limit).toBeGreaterThanOrEqual(0);
    expect(update).toBeGreaterThan(limit);
    expect(body).toMatch(/p_max_seats is null/i);
    expect(body).toMatch(/p_max_seats < 1/i);
    expect(body).toMatch(/'outcome', 'full'/i);
  });

  it('activates an invited row only and sets the join time', () => {
    const body = functionBody();
    expect(body).toMatch(/v_member\.status <> 'invited'/i);
    expect(body).toMatch(/v_member\.status = 'active'/i);
    expect(body).toMatch(/set status = 'active', joined_at = now\(\)/i);
    expect(body).toMatch(/and m\.status = 'invited'/i);
  });

  it('allows the service role only', () => {
    expect(migration).toMatch(
      /revoke all on function public\.accept_team_invite\(uuid, uuid, integer\)\s+from public, anon, authenticated/i
    );
    expect(migration).toMatch(
      /grant execute on function public\.accept_team_invite\(uuid, uuid, integer\)\s+to service_role/i
    );
    expect(functionBody()).toMatch(/security definer/i);
    expect(functionBody()).toMatch(/set search_path = public/i);
  });
});
