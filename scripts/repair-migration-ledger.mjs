#!/usr/bin/env node
// Repair or restore migration history records only.
//
// Default mode is a dry run. Apply mode needs --apply and the plan fingerprint
// printed by the dry run. Restore mode replaces the history table with rows
// from a saved history JSON file. This script never reads or executes
// migration SQL.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import {
  buildRepairPlan,
  evaluateDatabaseDrift,
  HISTORY_TABLE,
  historyMd5,
  readLiveHistory,
  readLocalMigrations,
  renderRepairSql,
  validateHistorySnapshot,
} from './lib/migrationLedger.mjs';

const HISTORY_SUMMARY_QUERY = `select count(*)::int as count, md5(string_agg(version || '|' || coalesce(name, ''), E'\\n' order by version)) as md5 from ${HISTORY_TABLE}`;

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function needsSsl(databaseUrl) {
  if (/[?&]sslmode=disable(?:&|$)/.test(databaseUrl)) return false;
  return !/@(localhost|127\.0\.0\.1)(?::\d+)?\//.test(databaseUrl);
}

function printPlan(plan) {
  const { summary } = plan;
  console.log('Migration ledger repair');
  console.log(`Local migration files: ${summary.localCount}`);
  console.log(`Live history rows:     ${summary.liveCount}`);
  console.log(`Already canonical:     ${summary.matchedCount}`);
  console.log(`Re-keyed local files:  ${summary.rekeyedCount}`);
  console.log(`Duplicate-name deletes:${summary.duplicateNameDeleteCount}`);
  console.log(`Rows to DELETE:        ${summary.deleteCount}`);
  console.log(`Rows to INSERT:        ${summary.insertCount}`);
  console.log(`Live rows after repair:${summary.finalCount}`);
  console.log('');
  console.log('--- DELETE history rows ---');
  for (const row of plan.deletes) {
    const note = row.reason === 'rekey-local-migration'
      ? `re-key to ${row.localVersion} ${row.localName} (${row.localFile})`
      : `duplicate name; canonical local row already exists`;
    console.log(`DELETE ${row.version}  ${row.name}  [${note}]`);
  }
  console.log('');
  console.log('--- INSERT history rows ---');
  for (const row of plan.inserts) {
    console.log(`INSERT ${row.version}  ${row.name}  (${row.file})`);
  }
  console.log('');
  console.log('--- Exact SQL (history table only) ---');
  console.log(renderRepairSql(plan));
  console.log('--- End SQL ---');
  console.log('');
  console.log(`Plan fingerprint: ${plan.fingerprint}`);
}

function printProblems(problems) {
  for (const problem of problems) {
    const message = typeof problem === 'string' ? problem : problem.message;
    console.error(`- ${message}`);
  }
}

function readHistoryFile(filePath) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`${filePath}: ${error.message}`);
  }
  const rows = Array.isArray(parsed) ? parsed : parsed?.history;
  if (!Array.isArray(rows)) {
    throw new Error(`${filePath}: expected an array or { "history": [...] }.`);
  }
  return rows;
}

function createClient(databaseUrl) {
  return new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
    ssl: needsSsl(databaseUrl) ? { rejectUnauthorized: false } : false,
  });
}

async function runRestore(snapshotRows, { dryRun, databaseUrl }) {
  const targetMd5 = historyMd5(snapshotRows);

  if (dryRun) {
    console.log(`Restore dry run: snapshot has ${snapshotRows.length} history rows, MD5 ${targetMd5}.`);
    console.log('DRY RUN ONLY. No database records were changed.');
    return;
  }

  if (!databaseUrl) {
    console.error('Restore apply mode needs a database URL. Set MIGRATION_LEDGER_DATABASE_URL or pass --database-url.');
    process.exitCode = 1;
    return;
  }

  const client = createClient(databaseUrl);
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query(`LOCK TABLE ${HISTORY_TABLE} IN EXCLUSIVE MODE`);

    const beforeResult = await client.query(HISTORY_SUMMARY_QUERY);
    const before = beforeResult.rows[0];

    await client.query(`DELETE FROM ${HISTORY_TABLE}`);
    for (const row of snapshotRows) {
      await client.query(
        `INSERT INTO ${HISTORY_TABLE} (version, name) VALUES ($1, $2)`,
        [row.version, row.name],
      );
    }

    const afterResult = await client.query(HISTORY_SUMMARY_QUERY);
    const after = afterResult.rows[0];
    if (Number(after.count) !== snapshotRows.length || after.md5 !== targetMd5) {
      await client.query('ROLLBACK');
      console.error('Restore verification failed. Transaction rolled back. Nothing was changed.');
      console.error(`Expected ${snapshotRows.length} rows with MD5 ${targetMd5}.`);
      console.error(`Found ${after.count} rows with MD5 ${after.md5 ?? 'null'}.`);
      process.exitCode = 1;
      return;
    }

    await client.query('COMMIT');
    console.log(`Migration history restored: ${after.count} rows, MD5 ${after.md5}.`);
    console.log(`Before restore: ${before.count} rows, MD5 ${before.md5 ?? 'null'}.`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(`Restore failed and was rolled back: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;
  const restorePath = argValue('--restore');
  const historyPath = argValue('--history');
  const planFingerprint = argValue('--plan');
  const migrationsDir = path.resolve(argValue('--migrations-dir') ?? 'supabase/migrations');
  const databaseUrl = argValue('--database-url')
    ?? process.env.MIGRATION_LEDGER_DATABASE_URL
    ?? process.env.DATABASE_URL;

  if (apply && dryRun) {
    console.error('Use either --dry-run or --apply, not both.');
    process.exit(1);
  }

  if (restorePath) {
    if (planFingerprint) {
      console.error('Use --restore or --plan, not both.');
      process.exit(1);
    }
    let snapshotRows;
    try {
      snapshotRows = readHistoryFile(restorePath);
    } catch (error) {
      console.error(`Could not read migration history file: ${error.message}`);
      process.exit(1);
    }
    const problems = validateHistorySnapshot(snapshotRows);
    if (problems.length > 0) {
      console.error('History snapshot check failed. Nothing was changed.');
      printProblems(problems);
      process.exit(1);
    }
    await runRestore(snapshotRows, { dryRun, databaseUrl });
    return;
  }

  let local;
  try {
    local = readLocalMigrations(migrationsDir);
  } catch (error) {
    console.error('Migration file check failed.');
    console.error(error.message);
    process.exit(1);
  }

  if (dryRun) {
    let live;
    if (historyPath) {
      try {
        live = readHistoryFile(historyPath);
      } catch (error) {
        console.error(`Could not read migration history file: ${error.message}`);
        process.exit(1);
      }
    } else {
      if (!databaseUrl) {
        console.error('No database URL. Set MIGRATION_LEDGER_DATABASE_URL (or DATABASE_URL), pass --database-url, or use --history <file> for an offline dry run.');
        process.exit(1);
      }
      const client = createClient(databaseUrl);
      try {
        await client.connect();
        live = await readLiveHistory((sql) => client.query(sql));
      } catch (error) {
        console.error(`Could not read live migration history: ${error.message}`);
        process.exitCode = 1;
        return;
      } finally {
        await client.end().catch(() => {});
      }
    }

    const plan = buildRepairPlan(local, live);
    if (!plan.ok) {
      console.error('Repair plan needs manual review. Nothing was changed.');
      printProblems(plan.problems);
      process.exitCode = 1;
      return;
    }
    if (plan.deletes.length === 0 && plan.inserts.length === 0) {
      console.log(`Migration ledger is already clean: ${local.length} local files match ${live.length} history rows.`);
      return;
    }
    printPlan(plan);
    console.log('DRY RUN ONLY. No database records were changed.');
    return;
  }

  if (!databaseUrl) {
    console.error('Apply mode needs a database URL. Set MIGRATION_LEDGER_DATABASE_URL or pass --database-url.');
    process.exit(1);
  }
  if (!planFingerprint) {
    console.error('Apply mode needs --plan <fingerprint> from the dry run.');
    process.exit(1);
  }

  const client = createClient(databaseUrl);

  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query(`LOCK TABLE ${HISTORY_TABLE} IN EXCLUSIVE MODE`);

    const live = await readLiveHistory((sql) => client.query(sql));
    const plan = buildRepairPlan(local, live);
    if (!plan.ok) {
      await client.query('ROLLBACK');
      console.error('Repair plan needs manual review. Nothing was changed.');
      printProblems(plan.problems);
      process.exitCode = 1;
      return;
    }
    if (plan.fingerprint !== planFingerprint) {
      await client.query('ROLLBACK');
      console.error('The live ledger no longer matches the approved plan. Nothing was changed.');
      console.error(`Approved fingerprint: ${planFingerprint}`);
      console.error(`Current fingerprint:  ${plan.fingerprint}`);
      process.exitCode = 1;
      return;
    }

    for (const row of plan.deletes) {
      const result = await client.query(
        `DELETE FROM ${HISTORY_TABLE} WHERE version = $1 AND name IS NOT DISTINCT FROM $2`,
        [row.version, row.name],
      );
      if (result.rowCount !== 1) {
        throw new Error(`Expected to delete one history row for ${row.version}/${row.name}, got ${result.rowCount}.`);
      }
    }

    for (const row of plan.inserts) {
      await client.query(
        `INSERT INTO ${HISTORY_TABLE} (version, name) VALUES ($1, $2)`,
        [row.version, row.name],
      );
    }

    const finalDrift = await evaluateDatabaseDrift({
      local,
      query: (sql) => client.query(sql),
    });
    if (!finalDrift.ok) {
      await client.query('ROLLBACK');
      console.error('Post-repair verification failed. Transaction rolled back. Nothing was changed.');
      printProblems(finalDrift.problems);
      process.exitCode = 1;
      return;
    }

    await client.query('COMMIT');
    console.log(`Migration ledger repaired: deleted ${plan.deletes.length} rows, inserted ${plan.inserts.length} rows.`);
    console.log(`Verified ${local.length} local files match ${local.length} live history rows. No table or data was changed.`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(`Repair failed and was rolled back: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

main();
