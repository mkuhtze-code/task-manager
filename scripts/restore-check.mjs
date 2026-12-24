#!/usr/bin/env node
// Weekly restore check. It loads the newest backup into a disposable Postgres
// and proves that key Dokkit tables exist and hold rows.
//
// Usage:
//   node scripts/restore-check.mjs --latest --database-url postgresql://...
//   node scripts/restore-check.mjs --file ./daily-set-dokkit-docket-2026-12-24.dump \
//     --database-url postgresql://...
//
// --latest downloads the newest daily-set app dump and its auth-users companion
// from the private Storage bucket. A --file run uses the companion with the
// same name when it sits next to the file.
//
// The target database must be disposable. The script refuses a database whose
// name does not contain test, restore, throwaway, temp or scratch unless
// RESTORE_ALLOW_RESET=1 is set.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  authCompanionName,
  BACKUP_BUCKET,
  formatBytes,
  isCustomDump,
  newestDailySetName,
  parseDumpName,
  REQUIRED_KEY_TABLES,
  RESTORE_STATUS_KEY,
} from './lib/backupPlan.mjs';
import {
  downloadObject,
  listObjects,
  readStorageConfig,
  uploadObject,
} from './lib/backupStorage.mjs';

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function fail(message) {
  console.error(`Restore check failed: ${message}`);
  process.exit(1);
}

function runPsql(databaseUrl, sql) {
  return execFileSync('psql', [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-tAc', sql], {
    encoding: 'utf8',
  }).trim();
}

function databaseName(databaseUrl) {
  try {
    const url = new URL(databaseUrl);
    return decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres';
  } catch {
    return '';
  }
}

function checkDisposable(databaseUrl) {
  if (process.env.RESTORE_ALLOW_RESET === '1' || process.argv.includes('--allow-reset')) return;
  const name = databaseName(databaseUrl);
  if (!/(test|restore|throwaway|temp|scratch)/i.test(name)) {
    fail(
      `Refusing to clear "${name || 'unknown'}". Use a disposable database whose name contains test or restore, or set RESTORE_ALLOW_RESET=1 for the CI local Supabase database.`,
    );
  }
}

function checkDumpFile(file, label) {
  if (!existsSync(file)) fail(`${label} does not exist: ${file}`);
  const sizeBytes = statSync(file).size;
  if (sizeBytes === 0) fail(`${label} is empty: ${file}`);
  const buffer = readFileSync(file);
  if (!isCustomDump(buffer)) fail(`${label} is unreadable or not a pg_dump custom-format file: ${file}`);
  const toc = spawnSync('pg_restore', ['--list', file], { encoding: 'utf8' });
  if (toc.error?.code === 'ENOENT') fail('pg_restore is not installed. Install the PostgreSQL client package first.');
  if (toc.status !== 0) {
    fail(`${label} archive is unreadable. ${(toc.stderr || '').trim().split('\n').slice(-3).join(' ')}`);
  }
  return { buffer, sizeBytes };
}

function pgRestore(databaseUrl, file, extraArgs, label) {
  const result = spawnSync(
    'pg_restore',
    ['--no-owner', '--no-privileges', '--exit-on-error', ...extraArgs, '--dbname', databaseUrl, file],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n').slice(-8).join('\n');
    fail(`${label} could not load the dump.\n${detail}`);
  }
}

async function main() {
  const fileArg = argValue('--file');
  const databaseUrl = argValue('--database-url') ?? process.env.RESTORE_DATABASE_URL;
  if (!databaseUrl) {
    fail('Set --database-url (or RESTORE_DATABASE_URL) to a disposable Postgres database.');
  }
  checkDisposable(databaseUrl);

  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'dokkit-restore-'));
  let dumpPath = fileArg ? path.resolve(fileArg) : '';
  let authDumpPath = '';
  let objectName = '';
  let authObjectName = '';

  try {
    if (!fileArg) {
      const config = readStorageConfig();
      const names = await listObjects(config, BACKUP_BUCKET);
      objectName = newestDailySetName(names);
      if (!objectName) {
        const dumps = names.map(parseDumpName).filter(Boolean);
        fail(
          dumps.length === 0
            ? `No backup dump exists in the private bucket "${BACKUP_BUCKET}". Run the backup job first.`
            : `No daily-set dump exists in "${BACKUP_BUCKET}". Found ${dumps.length} archive dump(s); the newest daily-set copy is missing.`,
        );
      }
      authObjectName = authCompanionName(objectName);
      if (!authObjectName || !names.includes(authObjectName)) {
        fail(`The auth-users companion dump for ${objectName} is missing in "${BACKUP_BUCKET}".`);
      }
      console.log(`Downloading ${BACKUP_BUCKET}/${objectName} and ${authObjectName}`);
      const mainBuffer = await downloadObject(config, BACKUP_BUCKET, objectName);
      const authBuffer = await downloadObject(config, BACKUP_BUCKET, authObjectName);
      dumpPath = path.join(tempDir, objectName);
      authDumpPath = path.join(tempDir, authObjectName);
      writeFileSync(dumpPath, mainBuffer);
      writeFileSync(authDumpPath, authBuffer);
    } else {
      objectName = path.basename(dumpPath);
      authObjectName = authCompanionName(objectName) ?? '';
      const sibling = authObjectName ? path.join(path.dirname(dumpPath), authObjectName) : '';
      if (sibling && existsSync(sibling)) authDumpPath = sibling;
    }

    const main = checkDumpFile(dumpPath, 'Dump');
    const auth = authDumpPath ? checkDumpFile(authDumpPath, 'Auth users companion') : null;
    if (!auth) {
      console.warn('Auth users companion was not found next to the dump. Restoring the app dump only; foreign keys to auth.users can fail.');
    }

    // Check both archives before clearing anything.
    console.log(`Dump OK: ${objectName} (${formatBytes(main.sizeBytes)}${auth ? ` + auth users ${formatBytes(auth.sizeBytes)}` : ''}). Resetting the disposable database.`);
    try {
      runPsql(databaseUrl, 'drop schema if exists public cascade; drop schema if exists supabase_migrations cascade;');
    } catch (error) {
      fail(`Could not prepare the disposable database. ${String(error?.stderr || error.message).trim()}`);
    }

    if (auth) {
      // Load schema first, then auth.users rows, then app rows, then foreign keys.
      // App rows reference auth.users, so the order matters when the target is a
      // fresh database with an empty auth.users table.
      pgRestore(databaseUrl, dumpPath, ['--section=pre-data'], 'pg_restore (schema)');
      pgRestore(databaseUrl, authDumpPath, [], 'pg_restore (auth users)');
      pgRestore(databaseUrl, dumpPath, ['--section=data'], 'pg_restore (app data)');
      pgRestore(databaseUrl, dumpPath, ['--section=post-data'], 'pg_restore (constraints)');
    } else {
      pgRestore(databaseUrl, dumpPath, [], 'pg_restore');
    }

    const rowCounts = {};
    for (const key of REQUIRED_KEY_TABLES) {
      const exists = runPsql(
        databaseUrl,
        `select count(*) from information_schema.tables where table_schema = 'public' and table_name = '${key.table}'`,
      );
      if (exists !== '1') fail(`Key table "${key.table}" (${key.label}) is missing after restore.`);
      const countText = runPsql(databaseUrl, `select count(*) from public."${key.table}"`);
      const count = Number(countText);
      if (!Number.isSafeInteger(count) || count <= 0) {
        fail(`Key table "${key.table}" (${key.label}) has ${countText || 'no'} rows after restore. It must be non-zero.`);
      }
      rowCounts[key.label] = count;
    }

    const checkedAt = new Date().toISOString();
    const status = {
      ok: true,
      checkedAt,
      bucket: BACKUP_BUCKET,
      objectName,
      authObjectName: auth ? authObjectName : null,
      sizeBytes: main.sizeBytes,
      rowCounts,
      tables: Object.fromEntries(REQUIRED_KEY_TABLES.map((key) => [key.label, key.table])),
    };

    const storageConfigured = Boolean(
      (process.env.BACKUP_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) &&
        (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.BACKUP_SUPABASE_SERVICE_ROLE_KEY),
    );
    if (storageConfigured) {
      const config = readStorageConfig();
      await uploadObject(
        config,
        BACKUP_BUCKET,
        RESTORE_STATUS_KEY,
        Buffer.from(JSON.stringify(status, null, 2)),
        'application/json',
      );
    } else if (!fileArg) {
      fail('Storage credentials are missing, so the restore status could not be recorded.');
    } else {
      console.log('Storage credentials not set; restore status file was not updated.');
    }

    console.log(`Restore check passed at ${checkedAt}.`);
    for (const key of REQUIRED_KEY_TABLES) {
      const suffix = key.note ? ` (${key.note})` : '';
      console.log(`  ${key.label}${suffix}: ${rowCounts[key.label]}`);
    }
    console.log(`Source dump: ${objectName}`);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
