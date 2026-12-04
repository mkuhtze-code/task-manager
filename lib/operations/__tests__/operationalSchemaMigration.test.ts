import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync('supabase/migrations/20261204195507_add_tasks_updated_at.sql', 'utf8');
const operationalMigration = readFileSync('supabase/migrations/20261204092457_dokkit_operational_requests_and_task_lifecycle.sql', 'utf8');

describe('operational schema migration contract', () => {
  it('defines the timestamp trigger function before the first operational triggers use it', () => {
    expect(operationalMigration).toMatch(/create or replace function public\.set_updated_at\(\)/i);
    expect(operationalMigration).toMatch(/alter table public\.tasks add column if not exists updated_at/i);
    expect(operationalMigration).toMatch(/create trigger tasks_set_updated_at before update on public\.tasks/i);
  });

  it('creates the task version token and keeps it current on every update', () => {
    expect(migration).toMatch(/alter table public\.tasks\s+add column if not exists updated_at timestamptz not null default now\(\)/i);
    expect(migration).toMatch(/create trigger tasks_set_updated_at\s+before update on public\.tasks/i);
    expect(migration).toMatch(/execute function public\.set_updated_at\(\)/i);
  });
});
