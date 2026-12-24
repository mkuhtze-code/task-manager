#!/usr/bin/env node
// Nightly logical backup of the live Dokkit database.
//
// 1. pg_dump takes two custom-format, compressed logical dumps:
//    - all Dokkit app tables, functions, policies and data in the public
//      schema, plus the supabase_migrations history;
//    - the auth.users rows (data only), because the app tables reference
//      auth.users and sign-in accounts must survive a restore.
// 2. Both files are uploaded to the private Supabase Storage bucket
//    "database-backups" in the same project.
// 3. The newest 7 backup dates are named daily-set-*.dump. Older dates are
//    named archive-*.dump. Only the newest 30 dates are kept.
// 4. A small status file is written for the Admin Database page.
//
// Usage:
//   BACKUP_DATABASE_URL=postgresql://... \
//   NEXT_PUBLIC_SUPABASE_URL=https://... SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/backup-database.mjs
//
// --output <path> saves the dumps locally and skips Storage. This is for tests
// and manual use; it does not update the live backup status.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BACKUP_BUCKET,
  BACKUP_STATUS_KEY,
  DAILY_SET_COUNT,
  dateStamp,
  dailySetAuthName,
  dailySetName,
  formatBytes,
  isCustomDump,
  planRetention,
  RETENTION_COUNT,
} from './lib/backupPlan.mjs';
import {
  ensurePrivateBucket,
  listObjects,
  moveObject,
  readStorageConfig,
  removeObjects,
  uploadObject,
} from './lib/backupStorage.mjs';

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function fail(message) {
  console.error(`Backup failed: ${message}`);
  process.exit(1);
}

function runPgDump(databaseUrl, file, extraArgs) {
  try {
    execFileSync(
      'pg_dump',
      [
        databaseUrl,
        '--format=custom',
        '--compress=9',
        '--no-owner',
        '--no-privileges',
        '--lock-wait-timeout=60000',
        ...extraArgs,
        '--file',
        file,
      ],
      { stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' },
    );
  } catch (error) {
    if (error?.code === 'ENOENT') {
      fail('pg_dump is not installed. Install the PostgreSQL client package first.');
    }
    const detail = error?.stderr ? String(error.stderr).trim().split('\n').slice(-4).join(' ') : error.message;
    fail(`pg_dump could not dump the database. ${detail}`);
  }
}

function readAndCheckDump(file, label) {
  const sizeBytes = statSync(file).size;
  const buffer = readFileSync(file);
  if (sizeBytes === 0 || !isCustomDump(buffer)) {
    fail(`${label} finished but the dump is empty or not a valid custom-format dump.`);
  }
  return { sizeBytes, buffer, sha256: createHash('sha256').update(buffer).digest('hex') };
}

async function main() {
  const output = argValue('--output');
  const databaseUrl = argValue('--database-url') ?? process.env.BACKUP_DATABASE_URL;
  if (!databaseUrl) {
    fail('Set BACKUP_DATABASE_URL to the live Docket Postgres connection string (session pooler URI).');
  }

  const now = new Date();
  const date = dateStamp(now);
  const objectName = dailySetName(date);
  const authObjectName = dailySetAuthName(date);
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'dokkit-backup-'));
  const dumpPath = path.join(tempDir, objectName);
  const authPath = path.join(tempDir, authObjectName);

  try {
    runPgDump(databaseUrl, dumpPath, ['--schema=public', '--schema=supabase_migrations']);
    runPgDump(databaseUrl, authPath, ['--data-only', '--table=auth.users']);

    const dump = readAndCheckDump(dumpPath, 'App pg_dump');
    const authDump = readAndCheckDump(authPath, 'Auth users pg_dump');
    console.log(
      `Dump ready: ${objectName} (${formatBytes(dump.sizeBytes)}, sha256 ${dump.sha256}) and ${authObjectName} (${formatBytes(authDump.sizeBytes)})`,
    );

    if (output) {
      const target = path.resolve(output);
      copyFileSync(dumpPath, target);
      copyFileSync(authPath, target.replace(/\.dump$/, '-auth-users.dump'));
      console.log(`Saved local dumps only: ${target} and its -auth-users.dump companion.`);
      console.log('Storage upload skipped (--output). Admin backup status was not changed.');
      return;
    }

    const config = readStorageConfig();
    const bucketState = await ensurePrivateBucket(config, BACKUP_BUCKET);
    console.log(`${bucketState.created ? 'Created' : 'Using'} private bucket "${BACKUP_BUCKET}".`);

    await uploadObject(config, BACKUP_BUCKET, objectName, dump.buffer, 'application/octet-stream');
    await uploadObject(config, BACKUP_BUCKET, authObjectName, authDump.buffer, 'application/octet-stream');

    const names = await listObjects(config, BACKUP_BUCKET);
    const plan = planRetention(names);
    for (const move of plan.moves) {
      await moveObject(config, BACKUP_BUCKET, move.from, move.to);
    }
    await removeObjects(config, BACKUP_BUCKET, plan.deletes);

    const status = {
      ok: true,
      date,
      backedUpAt: now.toISOString(),
      bucket: BACKUP_BUCKET,
      objectName,
      authObjectName,
      sizeBytes: dump.sizeBytes,
      authSizeBytes: authDump.sizeBytes,
      sha256: dump.sha256,
      keptCopies: plan.keptDates,
      dailySetCopies: Math.min(plan.keptDates, DAILY_SET_COUNT),
      retentionCopies: RETENTION_COUNT,
    };
    await uploadObject(
      config,
      BACKUP_BUCKET,
      BACKUP_STATUS_KEY,
      Buffer.from(JSON.stringify(status, null, 2)),
      'application/json',
    );

    console.log(`Uploaded: ${BACKUP_BUCKET}/${objectName} and ${authObjectName}`);
    console.log(
      `Kept ${plan.keptDates} backup dates. Newest ${Math.min(plan.keptDates, DAILY_SET_COUNT)} are daily-set. Pruned ${plan.deletes.length} old file(s).`,
    );
    console.log(`Backup complete at ${status.backedUpAt}.`);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
