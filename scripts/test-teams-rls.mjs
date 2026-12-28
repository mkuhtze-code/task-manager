#!/usr/bin/env node
// Proves the team schema and its RLS rules on a real PostgreSQL server.
//
// Usage:
//   DATABASE_URL=postgres://user:pass@host:5432/dokkit_test node scripts/test-teams-rls.mjs
//
// The database is reset, so its name must contain "test". The script:
//   1. builds the Supabase-shaped surface and the legacy team shape,
//   2. applies the real team migration and the security hardening migration,
//   3. runs the RLS scenario,
//   4. applies both migrations again and runs the scenario again, which
//      proves the migrations are safe to repeat.
//
// CI runs this against a Postgres service. Locally, any disposable database
// works.
import { readFileSync } from 'node:fs';
import { Client } from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required and must point at a disposable database.');
  process.exit(1);
}

function read(path) {
  return readFileSync(path, 'utf8');
}

const bootstrap = read('supabase/tests/teams_rls_bootstrap.sql');
const legacy = read('supabase/tests/teams_rls_legacy.sql');
const scenario = read('supabase/tests/teams_rls.sql');
const migration = read(
  'supabase/migrations/20261212120000_teams_read_model.sql'
);
const hardening = read(
  'supabase/migrations/20270110120000_team_members_service_role_writes.sql'
);

const client = new Client({ connectionString: databaseUrl });

try {
  await client.connect();

  const { rows } = await client.query('select current_database() as name');
  const databaseName = rows[0].name;
  if (!/test/i.test(databaseName) && process.env.ALLOW_TEAMS_RLS_RESET !== '1') {
    throw new Error(
      `Refusing to reset "${databaseName}": the database name must contain "test".`
    );
  }

  const version = (await client.query('show server_version')).rows[0]
    .server_version;

  await client.query(`
    drop schema if exists public cascade;
    drop schema if exists auth cascade;
    create schema public;
  `);

  console.log('1. Bootstrap: Supabase-shaped auth, settings and legacy team tables');
  await client.query(bootstrap);
  await client.query(legacy);

  console.log('2. Apply the team migration and the hardening migration');
  await client.query(migration);
  await client.query(hardening);

  console.log('3. Run the RLS scenario');
  await client.query(scenario);

  console.log('4. Apply both migrations again');
  await client.query(migration);
  await client.query(hardening);

  console.log('5. Run the RLS scenario again');
  await client.query(scenario);

  console.log(`Team RLS passed on PostgreSQL ${version}.`);
  console.log('Policies hold, the legacy backfill holds, and the migrations rerun safely.');
} catch (error) {
  console.error('Team RLS failed.');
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
