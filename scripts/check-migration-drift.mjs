#!/usr/bin/env node
// Fast migration-history drift guard.
//
// Compares supabase/migrations with supabase_migrations.schema_migrations.
// With a database URL it checks the real history. Without one, --if-configured
// checks local file names only so the build validation gate stays offline-safe.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import {
  checkDrift,
  evaluateDatabaseDrift,
  readLocalMigrations,
} from './lib/migrationLedger.mjs';

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function printProblems(problems) {
  for (const problem of problems) {
    console.error(`- ${problem.message}`);
  }
}

function readHistoryFile(filePath) {
  const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  const rows = Array.isArray(parsed) ? parsed : parsed.history;
  if (!Array.isArray(rows)) {
    throw new Error(`${filePath}: expected an array or { "history": [...] }.`);
  }
  return rows;
}

function needsSsl(databaseUrl) {
  if (/[?&]sslmode=disable(?:&|$)/.test(databaseUrl)) return false;
  return !/@(localhost|127\.0\.0\.1)(?::\d+)?\//.test(databaseUrl);
}

async function main() {
  const localOnly = process.argv.includes('--local-only');
  const ifConfigured = process.argv.includes('--if-configured');
  const historyPath = argValue('--history');
  const databaseUrl = argValue('--database-url')
    ?? process.env.MIGRATION_DRIFT_DATABASE_URL
    ?? (ifConfigured ? undefined : process.env.DATABASE_URL);
  const migrationsDir = path.resolve(argValue('--migrations-dir') ?? 'supabase/migrations');

  let local;
  try {
    local = readLocalMigrations(migrationsDir);
  } catch (error) {
    console.error('Migration file check failed.');
    console.error(error.message);
    process.exit(1);
  }

  if (localOnly || (ifConfigured && !historyPath && !databaseUrl)) {
    console.log(`Migration file guard OK: ${local.length} local migrations have unique versions and names. Live history not checked (no database URL).`);
    return;
  }

  if (historyPath) {
    let live;
    try {
      live = readHistoryFile(historyPath);
    } catch (error) {
      console.error(`Could not read migration history file: ${error.message}`);
      process.exit(1);
    }
    const drift = checkDrift(local, live);
    if (!drift.ok) {
      console.error(`Migration history drift found: ${local.length} local migration(s), ${live.length} live history row(s).`);
      printProblems(drift.problems);
      process.exit(1);
    }
    console.log(`Migration history matches ${local.length} local migrations. Names are unique.`);
    return;
  }

  if (!databaseUrl) {
    console.error('No database URL. Set MIGRATION_DRIFT_DATABASE_URL (or DATABASE_URL), or pass --database-url. Use --local-only to check file names only.');
    process.exit(1);
  }

  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
    ssl: needsSsl(databaseUrl) ? { rejectUnauthorized: false } : false,
  });

  try {
    await client.connect();
    const drift = await evaluateDatabaseDrift({
      local,
      query: (sql) => client.query(sql),
    });
    if (!drift.ok) {
      console.error(`Migration history drift found: ${local.length} local migration(s), ${drift.liveCount ?? 'no'} live history row(s).`);
      printProblems(drift.problems);
      process.exitCode = 1;
      return;
    }
    console.log(`Migration history matches ${local.length} local migrations. Names are unique.`);
  } catch (error) {
    console.error(`Migration drift guard could not complete: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

main();
