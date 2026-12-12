#!/usr/bin/env node
// Proves the team RLS on a disposable Supabase project.
//
// This is a one-off cloud check, not a CI job. It uses the hosted auth schema
// and the hosted auth.uid() / auth.jwt() functions, and it applies the older
// migrations so their policies exist before the team migration.
//
// Usage:
//   ALLOW_TEAMS_RLS_SUPABASE=1 \
//   DATABASE_URL='postgresql://postgres.<ref>:...@aws-1-<region>.pooler.supabase.com:5432/postgres' \
//   node scripts/test-teams-rls-supabase.mjs
//
// The script refuses a database that is not empty or does not have auth.users,
// so it cannot run against a project with data. Delete the project after use.
import { readFileSync, readdirSync } from 'node:fs';
import { Client } from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required.');
  process.exit(1);
}
if (process.env.ALLOW_TEAMS_RLS_SUPABASE !== '1') {
  console.error('Set ALLOW_TEAMS_RLS_SUPABASE=1 to run against a disposable Supabase project.');
  process.exit(1);
}

const TEAM_MIGRATION = '20261212120000_teams_read_model.sql';
const migrationsDir = 'supabase/migrations';
const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql') && name !== TEAM_MIGRATION)
  .sort();
const teamMigrationPath = `${migrationsDir}/${TEAM_MIGRATION}`;

const read = (path) => readFileSync(path, 'utf8');

const client = new Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

try {
  await client.connect();

  const state = (
    await client.query(`
      select
        current_user as role,
        current_database() as database,
        (select count(*) from auth.users) as auth_users,
        to_regclass('public.tasks') is null as no_tasks,
        to_regclass('public.teams') is null as no_teams,
        (select version()) as version
    `)
  ).rows[0];

  if ((state.auth_users !== '0' && Number(state.auth_users) !== 0) || !state.no_tasks || !state.no_teams) {
    throw new Error(
      `Refusing to seed: expected an empty disposable project, found ${state.auth_users} auth users, tasks=${!state.no_tasks}, teams=${!state.no_teams}.`
    );
  }

  console.log(`Project is empty (role ${state.role}, ${state.version.split(',')[0]}).`);

  console.log('1. Apply supabase/schema.sql');
  await client.query(read('supabase/schema.sql'));

  console.log(`2. Apply ${migrationFiles.length} older migrations`);
  for (const name of migrationFiles) {
    await client.query(read(`${migrationsDir}/${name}`));
  }

  const olderPolicy = (
    await client.query(`
      select count(*)::int as count
      from pg_policies
      where schemaname = 'public'
        and tablename = 'tasks'
        and policyname = 'deny oauth clients direct data api access'
    `)
  ).rows[0].count;
  if (olderPolicy !== 1) {
    throw new Error('The older restrictive OAuth policy is missing on public.tasks.');
  }

  if ((await client.query(`select to_regclass('public.teams') as teams`)).rows[0].teams) {
    throw new Error('The team migration ran in the older chain; the legacy shape cannot be tested.');
  }

  const hostedUid = (
    await client.query(`
      select
        pg_get_functiondef('auth.uid()'::regprocedure) like '%request.jwt.claim.sub%' as uid_uses_jwt,
        pg_get_functiondef('auth.jwt()'::regprocedure) like '%request.jwt.claims%' as jwt_uses_claims
    `)
  ).rows[0];
  if (!hostedUid.uid_uses_jwt || !hostedUid.jwt_uses_claims) {
    throw new Error('auth.uid() or auth.jwt() is not the hosted definition.');
  }

  console.log('3. Seed hosted auth users and the legacy team shape');
  await client.query(read('supabase/tests/teams_rls_supabase_seed.sql'));

  console.log('4. Apply the team migration');
  await client.query(read(teamMigrationPath));

  console.log('5. Run the RLS scenario');
  await client.query(read('supabase/tests/teams_rls.sql'));

  console.log('6. Apply the same migration again');
  await client.query(read(teamMigrationPath));

  console.log('7. Run the RLS scenario again');
  await client.query(read('supabase/tests/teams_rls.sql'));

  console.log(`Team RLS passed on hosted Supabase (${state.version.split(',')[0]}).`);
  console.log('Hosted auth functions, older policies, backfill and rerun all hold.');
} catch (error) {
  console.error('Team RLS on Supabase failed.');
  console.error(error instanceof Error ? error.message : String(error));
  if (error && typeof error === 'object') {
    for (const key of ['detail', 'hint', 'where', 'context', 'position']) {
      if (error[key]) console.error(`${key}: ${error[key]}`);
    }
  }
  process.exitCode = 1;
} finally {
  await client.end();
}
