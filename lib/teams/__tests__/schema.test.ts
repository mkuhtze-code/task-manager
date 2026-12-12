import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Source-level checks for the team schema and its RLS rules.
 *
 * These prove what the repository defines. They do not run the policies: a
 * live database run is still required before the owner signs teams off.
 */

const migration = readFileSync(
  'supabase/migrations/20261212120000_teams_read_model.sql',
  'utf8'
);

function policy(name: string): string {
  const start = migration.indexOf(`create policy "${name}"`);
  expect(start, `policy ${name} is missing`).toBeGreaterThanOrEqual(0);
  const next = migration.indexOf('create policy "', start + 1);
  const drop = migration.indexOf('drop policy if exists "', start + 1);
  const end = [next, drop].filter((index) => index > start).sort((a, b) => a - b)[0];
  return migration.slice(start, end ?? migration.length);
}

function functionBody(name: string): string {
  const start = migration.indexOf(`function public.${name}`);
  expect(start, `function ${name} is missing`).toBeGreaterThanOrEqual(0);
  const end = migration.indexOf('$$;', start);
  return migration.slice(start, end + 3);
}

const POLICY_NAMES = [
  'teams read by members',
  'teams created by owner',
  'teams updated by owner',
  'teams deleted by owner',
  'team members read by team',
  'team members added by admins',
  'team members updated by admins',
  'team members removed by admins or self',
];

const POLICY_BODIES = POLICY_NAMES.map(policy).join('\n');

describe('team schema', () => {
  it('creates both tables in a rerunnable way', () => {
    expect(migration).toMatch(/create table if not exists public\.teams\s*\(/i);
    expect(migration).toMatch(/create table if not exists public\.team_members\s*\(/i);
    expect(migration).toMatch(/alter table public\.teams\s+add column if not exists name text/i);
    expect(migration).toMatch(/alter table public\.teams\s+add column if not exists owner_id uuid/i);
    expect(migration).toMatch(
      /alter table public\.team_members add column if not exists role text not null default 'member'/i
    );
    expect(migration).toMatch(
      /alter table public\.team_members add column if not exists status text not null default 'active'/i
    );
  });

  it('allows admin and member only, and no owner role', () => {
    expect(migration).toMatch(
      /role text not null default 'member' check \(role in \('admin', 'member'\)\)/i
    );
    expect(migration).toMatch(
      /add constraint team_members_role_check check \(role in \('admin', 'member'\)\)/i
    );
    expect(migration).not.toMatch(/check \(role in \('owner'/i);
  });

  it('backfills owner_id from an active owner row before the role goes away', () => {
    const backfillIndex = migration.indexOf(
      'update public.teams t\nset owner_id = pick.user_id'
    );
    const normalizeIndex = migration.indexOf(
      "set role = case when role = 'owner'"
    );
    const constraintIndex = migration.indexOf(
      'add constraint team_members_role_check'
    );
    expect(backfillIndex).toBeGreaterThanOrEqual(0);
    expect(normalizeIndex).toBeGreaterThan(backfillIndex);
    expect(constraintIndex).toBeGreaterThan(normalizeIndex);

    expect(migration).toMatch(/where m\.role = 'owner'\s+and m\.status = 'active'/i);
    expect(migration).toMatch(/and t\.owner_id is null/i);
    expect(migration).toMatch(
      /order by m\.team_id, m\.joined_at asc nulls last, m\.user_id asc/i
    );
  });

  it('normalizes any unexpected role so the new rule can always be added', () => {
    expect(migration).toMatch(
      /set role = case when role = 'owner' then 'admin' else 'member' end/i
    );
    expect(migration).toMatch(/where role not in \('admin', 'member'\)/i);
  });

  it('drops any older role rule by definition, not by name', () => {
    expect(migration).toMatch(/from pg_constraint c/i);
    expect(migration).toMatch(/pg_get_constraintdef\(c\.oid\) ilike '%role%'/i);
    expect(migration).toMatch(
      /execute format\('alter table public\.team_members drop constraint %I', target\.conname\)/i
    );
  });

  it('keys one membership per person per team and indexes the read paths', () => {
    expect(migration).toMatch(/primary key \(team_id, user_id\)/i);
    expect(migration).toMatch(
      /create index if not exists team_members_active_by_user\s+on public\.team_members \(user_id, status\)/i
    );
    expect(migration).toMatch(
      /create index if not exists team_members_by_team\s+on public\.team_members \(team_id, status\)/i
    );
  });
});

describe('team RLS', () => {
  it('enables row level security on both tables', () => {
    expect(migration).toMatch(/alter table public\.teams enable row level security;/i);
    expect(migration).toMatch(
      /alter table public\.team_members enable row level security;/i
    );
  });

  it('clears every existing policy on both tables before it defines its own', () => {
    const clearIndex = migration.indexOf('from pg_policies');
    const firstCreate = migration.indexOf('create policy "');
    expect(clearIndex).toBeGreaterThanOrEqual(0);
    expect(firstCreate).toBeGreaterThan(clearIndex);
    expect(migration).toMatch(/where schemaname = 'public'\s+and tablename in \('teams', 'team_members'\)/i);
    expect(migration).toMatch(/drop policy %I on public\.%I/i);

    const creates = migration.match(/create policy "/g) ?? [];
    // Eight rules plus one restrictive rule on each table.
    expect(creates).toHaveLength(10);
    expect(migration).not.toMatch(/drop policy if exists/i);
  });

  it('lets an active member or the owner read a team', () => {
    const read = policy('teams read by members');
    expect(read).toMatch(/on public\.teams/i);
    expect(read).toMatch(/for select/i);
    // The owner test compares the row directly so INSERT ... RETURNING can
    // read back the team it just created.
    expect(read).toMatch(
      /using \(owner_id = auth\.uid\(\) or public\.is_team_member\(id\)\)/i
    );
    expect(read).not.toMatch(/using \(true\)/i);
  });

  it('lets only a paid person create a team they own', () => {
    const insert = policy('teams created by owner');
    expect(insert).toMatch(/for insert/i);
    expect(insert).toMatch(
      /with check \(owner_id = auth\.uid\(\) and public\.user_is_pro\(\)\)/i
    );
  });

  it('lets only the owner change a team, so an admin cannot take it over', () => {
    const update = policy('teams updated by owner');
    expect(update).toMatch(/for update/i);
    expect(update).toMatch(/using \(public\.is_team_owner\(id\)\)/i);
    expect(update).toMatch(/with check \(public\.is_team_owner\(id\)\)/i);
    // No team policy may grant an admin the team row.
    expect(POLICY_BODIES).not.toMatch(/is_team_admin\(id\)/i);
    expect(migration).not.toMatch(/create policy "teams updated by admins"/i);
  });

  it('lets only the owner delete a team', () => {
    const remove = policy('teams deleted by owner');
    expect(remove).toMatch(/for delete/i);
    expect(remove).toMatch(/using \(public\.is_team_owner\(id\)\)/i);
  });

  it('shows membership rows to the team, the owner, or the person', () => {
    const read = policy('team members read by team');
    expect(read).toMatch(/on public\.team_members/i);
    expect(read).toMatch(/for select/i);
    expect(read).toMatch(/public\.is_team_member\(team_id\)/i);
    expect(read).toMatch(/public\.is_team_owner\(team_id\)/i);
    expect(read).toMatch(/user_id = auth\.uid\(\)/i);
  });

  it('lets an admin or the owner add people, with no owner role claim', () => {
    const insert = policy('team members added by admins');
    expect(insert).toMatch(/for insert/i);
    expect(insert).toMatch(/with check \(public\.is_team_admin\(team_id\)\)/i);
    expect(insert).not.toMatch(/role/i);
  });

  it('lets an admin or the owner change roles and remove people, or anyone leave', () => {
    const update = policy('team members updated by admins');
    expect(update).toMatch(/for update/i);
    expect(update).toMatch(/using \(public\.is_team_admin\(team_id\)\)/i);
    expect(update).toMatch(/with check \(public\.is_team_admin\(team_id\)\)/i);

    const remove = policy('team members removed by admins or self');
    expect(remove).toMatch(/for delete/i);
    expect(remove).toMatch(
      /using \(public\.is_team_admin\(team_id\) or user_id = auth\.uid\(\)\)/i
    );
  });

  it('denies OAuth clients direct Data API access to both tables', () => {
    expect(migration).toMatch(
      /create policy "deny oauth clients direct data api access" on public\.teams\s+as restrictive/i
    );
    expect(migration).toMatch(
      /create policy "deny oauth clients direct data api access" on public\.team_members\s+as restrictive/i
    );
    const restrictive = migration.slice(
      migration.indexOf('create policy "deny oauth clients direct data api access"')
    );
    expect(restrictive.match(/\(auth\.jwt\(\) ->> 'client_id'\) is null/g)).toHaveLength(4);
  });

  it('never opens a policy to anonymous callers or every row', () => {
    expect(migration).not.toMatch(/to anon/i);
    expect(migration).not.toMatch(/using \(true\)/i);
    expect(migration).not.toMatch(/with check \(true\)/i);
  });
});

describe('owner_id is the only owner truth', () => {
  it('no policy mentions an owner role', () => {
    expect(POLICY_BODIES).not.toMatch(/'owner'/i);
    expect(POLICY_BODIES).not.toMatch(/role\s*=\s*'owner'/i);
  });

  it('defines an owner predicate that reads teams.owner_id', () => {
    expect(migration).toMatch(
      /create or replace function public\.is_team_owner\(p_team_id uuid\)/i
    );
    const body = functionBody('is_team_owner');
    expect(body).toMatch(/security definer/i);
    expect(body).toMatch(/set search_path = public/i);
    expect(body).toMatch(/auth\.jwt\(\) ->> 'client_id' is not null/i);
    expect(body).toMatch(/t\.owner_id = auth\.uid\(\)/i);
  });

  it('keeps membership free of ownership', () => {
    const body = functionBody('is_team_member');
    expect(body).toMatch(/m\.status = 'active'/i);
    expect(body).not.toMatch(/owner/i);
  });

  it('treats the owner as an admin without depending on a role row', () => {
    const body = functionBody('is_team_admin');
    expect(body).toMatch(/public\.is_team_owner\(p_team_id\)/i);
    expect(body).toMatch(/m\.role = 'admin'/i);
    expect(body).not.toMatch(/'owner'/i);
  });
});
