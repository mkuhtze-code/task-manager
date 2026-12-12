import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/20261214120000_team_activity.sql',
  'utf8'
);

describe('team activity schema', () => {
  it('creates one log table with the known actions', () => {
    expect(migration).toMatch(
      /create table if not exists public\.team_activity\s*\(/i
    );
    expect(migration).toMatch(/team_id uuid not null references public\.teams/i);
    expect(migration).toMatch(/actor_id uuid not null references auth\.users/i);
    expect(migration).toMatch(
      /target_user_id uuid references auth\.users\(id\) on delete set null/i
    );
    for (const action of [
      'team_created',
      'member_invited',
      'invite_accepted',
      'invite_declined',
      'role_changed',
      'member_removed',
      'invite_cancelled',
    ]) {
      expect(migration).toContain(`'${action}'`);
    }
  });

  it('indexes the newest rows for one team', () => {
    expect(migration).toMatch(
      /create index if not exists team_activity_by_team\s+on public\.team_activity \(team_id, created_at desc\)/i
    );
  });

  it('lets the team read, and gives the Data API no write path', () => {
    expect(migration).toMatch(
      /alter table public\.team_activity enable row level security;/i
    );
    expect(migration).toMatch(
      /create policy "team activity read by team" on public\.team_activity\s+for select\s+using \(public\.is_team_owner\(team_id\) or public\.is_team_member\(team_id\)\)/i
    );
    expect(migration).not.toMatch(/for insert/i);
    expect(migration).not.toMatch(/for update/i);
    expect(migration).not.toMatch(/for delete/i);
    expect(migration).not.toMatch(/using \(true\)/i);
  });

  it('denies OAuth clients and clears old policies on a rerun', () => {
    expect(migration).toMatch(/from pg_policies/i);
    expect(migration).toMatch(/drop policy %I on public\.team_activity/i);
    expect(migration).toMatch(
      /create policy "deny oauth clients direct data api access" on public\.team_activity\s+as restrictive/i
    );
  });
});
