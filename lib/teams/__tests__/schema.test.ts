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
const oauthMigration = readFileSync(
  'supabase/migrations/20261201110000_restrict_oauth_tokens_to_mcp.sql',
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

  it('allows exactly the three roles and three membership states', () => {
    expect(migration).toMatch(
      /role text not null default 'member' check \(role in \('owner', 'admin', 'member'\)\)/i
    );
    expect(migration).toMatch(
      /status text not null default 'active' check \(status in \('active', 'invited', 'removed'\)\)/i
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

  it('drops every policy before recreating it, so the file can run twice', () => {
    const creates = migration.match(/create policy "/g) ?? [];
    const drops = migration.match(/drop policy if exists "/g) ?? [];
    expect(creates).toHaveLength(8);
    expect(drops).toHaveLength(creates.length);
  });

  it('lets only active members read a team', () => {
    const read = policy('teams read by members');
    expect(read).toMatch(/on public\.teams/i);
    expect(read).toMatch(/for select/i);
    expect(read).toMatch(/using \(public\.is_team_member\(id\)\)/i);
    expect(read).not.toMatch(/using \(true\)/i);
  });

  it('lets only a person create a team they own', () => {
    const insert = policy('teams created by owner');
    expect(insert).toMatch(/for insert/i);
    expect(insert).toMatch(/with check \(owner_id = auth\.uid\(\)\)/i);
  });

  it('lets only admins change a team, and only the owner delete it', () => {
    const update = policy('teams updated by admins');
    expect(update).toMatch(/for update/i);
    expect(update).toMatch(/using \(public\.is_team_admin\(id\)\)/i);
    expect(update).toMatch(/with check \(public\.is_team_admin\(id\)\)/i);

    const remove = policy('teams deleted by owner');
    expect(remove).toMatch(/for delete/i);
    expect(remove).toMatch(/using \(public\.is_team_owner\(id\)\)/i);
  });

  it('shows membership rows to the team, and a person their own row', () => {
    const read = policy('team members read by team');
    expect(read).toMatch(/on public\.team_members/i);
    expect(read).toMatch(/for select/i);
    expect(read).toMatch(
      /using \(public\.is_team_member\(team_id\) or user_id = auth\.uid\(\)\)/i
    );
  });

  it('lets an admin add people, and lets the first owner claim the team', () => {
    const insert = policy('team members added by admins or owner');
    expect(insert).toMatch(/for insert/i);
    expect(insert).toMatch(/with check \(/i);
    expect(insert).toMatch(/public\.is_team_admin\(team_id\)/i);
    expect(insert).toMatch(
      /user_id = auth\.uid\(\) and role = 'owner' and public\.is_team_owner\(team_id\)/i
    );
  });

  it('lets admins change roles and remove people, and anyone leave', () => {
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

  it('never opens a policy to anonymous callers or every row', () => {
    expect(migration).not.toMatch(/to anon/i);
    expect(migration).not.toMatch(/using \(true\)/i);
    expect(migration).not.toMatch(/with check \(true\)/i);
  });
});

describe('the predicates the policies call', () => {
  it('define an owner predicate that is security definer and OAuth-safe', () => {
    expect(migration).toMatch(
      /create or replace function public\.is_team_owner\(p_team_id uuid\)/i
    );
    const start = migration.indexOf('function public.is_team_owner');
    const body = migration.slice(start, migration.indexOf('alter table public.teams enable', start));
    expect(body).toMatch(/security definer/i);
    expect(body).toMatch(/set search_path = public/i);
    expect(body).toMatch(/auth\.jwt\(\) ->> 'client_id' is not null/i);
    expect(body).toMatch(/t\.owner_id = auth\.uid\(\)/i);
  });

  it('read membership from an active row only', () => {
    expect(oauthMigration).toMatch(
      /create or replace function public\.is_team_member\(p_team_id uuid\)/i
    );
    expect(oauthMigration).toMatch(/m\.status = 'active'/i);
    expect(oauthMigration).toMatch(/m\.role in \('owner', 'admin'\)/i);
  });
});
