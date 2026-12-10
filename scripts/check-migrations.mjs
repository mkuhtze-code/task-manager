#!/usr/bin/env node
// Applies the baseline schema and every migration to an empty database.
//
// CI starts a fresh local Supabase stack, then runs this script with
// DATABASE_URL pointing at it. Run with --static to check the file names only.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

const staticOnly = process.argv.includes('--static');
const root = process.cwd();
const migrationsDir = path.join(root, 'supabase', 'migrations');
const baselinePath = path.join(root, 'supabase', 'schema.sql');

const files = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort();

const seen = new Map();
const problems = [];
for (const name of files) {
  const match = /^(\d{14})_([a-z0-9_]+)\.sql$/.exec(name);
  if (!match) {
    problems.push(`${name}: expected <14 digits>_<snake_case>.sql`);
    continue;
  }
  if (seen.has(match[1])) {
    problems.push(`${match[1]}: used by ${seen.get(match[1])} and ${name}`);
  }
  seen.set(match[1], name);
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}

console.log(`Checked ${files.length} migration files: 14-digit versions, all unique.`);

if (staticOnly) process.exit(0);

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required and must point at an empty Supabase database.');
  process.exit(1);
}

function psql(file) {
  execFileSync('psql', [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-q', '-f', file], {
    stdio: 'inherit',
  });
}

function supabase(args) {
  try {
    execFileSync('supabase', args, { stdio: 'inherit' });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    execFileSync('npx', ['--yes', 'supabase', ...args], { stdio: 'inherit' });
  }
}

try {
  console.log('Applying supabase/schema.sql');
  psql(baselinePath);

  console.log(`Applying ${files.length} migrations with supabase db push`);
  supabase(['db', 'push', `--remote=${databaseUrl}`, '--yes', '--skip-vault']);
} catch {
  console.error('Fresh-database migration check failed.');
  process.exit(1);
}

const probe = `
  select case when
    (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'prediction_log'
        and column_name = 'outcome_source') = 1
    and (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'tasks'
        and column_name = 'capture_request_id') = 1
    and to_regclass('public.capture_learned_rules') is not null
    and to_regclass('public.google_drive_connections') is not null
    and (select count(*) from supabase_migrations.schema_migrations) = ${files.length}
  then 'ok' else 'missing' end;
`;

const result = execFileSync('psql', [databaseUrl, '-tAc', probe], {
  encoding: 'utf8',
}).trim();

if (result !== 'ok') {
  console.error(`Fresh database is missing an expected object or history row: ${result}`);
  process.exit(1);
}

console.log(`Fresh database applied all ${files.length} migrations with the expected objects.`);
