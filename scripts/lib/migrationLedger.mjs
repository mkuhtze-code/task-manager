import crypto from 'node:crypto';
import { readdirSync } from 'node:fs';

export const HISTORY_TABLE = 'supabase_migrations.schema_migrations';
export const HISTORY_QUERY = `select version, name from ${HISTORY_TABLE} order by version`;

const MIGRATION_FILE_PATTERN = /^(\d{14})_([a-z0-9_]+)\.sql$/;

export function historyMd5(rows) {
  const text = [...rows]
    .map((row) => ({ version: row.version, name: row.name ?? '' }))
    .sort((a, b) => (a.version < b.version ? -1 : a.version > b.version ? 1 : 0))
    .map((row) => `${row.version}|${row.name}`)
    .join('\n');
  return crypto.createHash('md5').update(text).digest('hex');
}

export function validateHistorySnapshot(rows) {
  const problems = [];
  if (!Array.isArray(rows) || rows.length === 0) {
    return ['Snapshot must contain at least one history row.'];
  }
  const seenVersions = new Set();
  rows.forEach((row, index) => {
    const label = `Row ${index + 1}`;
    if (!row || typeof row !== 'object') {
      problems.push(`${label}: expected an object.`);
      return;
    }
    if (typeof row.version !== 'string' || !/^\d{14}$/.test(row.version)) {
      problems.push(`${label}: version must be 14 digits.`);
    } else if (seenVersions.has(row.version)) {
      problems.push(`Version ${row.version} appears more than once in the snapshot.`);
    } else {
      seenVersions.add(row.version);
    }
    if (typeof row.name !== 'string' || row.name.length === 0) {
      problems.push(`${label}: name must be a non-empty string.`);
    }
  });
  return problems;
}

export function parseMigrationFilename(filename) {
  const match = MIGRATION_FILE_PATTERN.exec(filename);
  if (!match) return null;
  const version = match[1];
  const name = match[2];
  return {
    version,
    name,
    file: filename,
    fileStem: filename.slice(0, -4),
  };
}

export function readLocalMigrations(migrationsDir) {
  const files = readdirSync(migrationsDir)
    .filter((filename) => filename.endsWith('.sql'))
    .sort();

  const local = [];
  const problems = [];
  const versions = new Map();
  const names = new Map();

  for (const filename of files) {
    const parsed = parseMigrationFilename(filename);
    if (!parsed) {
      problems.push({
        code: 'INVALID_FILENAME',
        message: `${filename}: expected <14 digits>_<snake_case>.sql`,
      });
      continue;
    }
    if (versions.has(parsed.version)) {
      problems.push({
        code: 'DUPLICATE_LOCAL_VERSION',
        message: `Local migration version ${parsed.version} is used by both ${versions.get(parsed.version)} and ${filename}.`,
      });
    }
    if (names.has(parsed.name)) {
      problems.push({
        code: 'DUPLICATE_LOCAL_NAME',
        message: `Local migration name "${parsed.name}" is used by both ${names.get(parsed.name)} and ${filename}.`,
      });
    }
    versions.set(parsed.version, filename);
    names.set(parsed.name, filename);
    local.push(parsed);
  }

  if (problems.length > 0) {
    const error = new Error(problems.map((problem) => problem.message).join('\n'));
    error.code = 'INVALID_LOCAL_MIGRATIONS';
    error.problems = problems;
    throw error;
  }

  return local.sort((a, b) => a.version.localeCompare(b.version));
}

export function isMissingHistoryTable(error) {
  if (!error) return false;
  if (error.code === '42P01') return true;
  return /supabase_migrations\.schema_migrations/i.test(error.message ?? '')
    && /(does not exist|undefined table|relation .* does not exist)/i.test(error.message ?? '');
}

export async function readLiveHistory(query) {
  const result = await query(HISTORY_QUERY);
  return Array.isArray(result) ? result : result.rows ?? [];
}

export function checkDrift(local, live) {
  const problems = [];
  const localByVersion = new Map(local.map((migration) => [migration.version, migration]));
  const liveByVersion = new Map();
  const liveNames = new Map();

  for (const row of live) {
    if (liveByVersion.has(row.version)) {
      problems.push({
        code: 'DUPLICATE_LIVE_VERSION',
        version: row.version,
        name: row.name,
        message: `Live migration history contains more than one row for version ${row.version}.`,
      });
      continue;
    }
    liveByVersion.set(row.version, row);

    const name = row.name ?? '';
    const entries = liveNames.get(name) ?? [];
    entries.push(row);
    liveNames.set(name, entries);
  }

  for (const [name, rows] of liveNames) {
    if (rows.length > 1) {
      problems.push({
        code: 'DUPLICATE_NAME',
        name,
        versions: rows.map((row) => row.version),
        message: `Live migration name ${name ? `"${name}"` : '(empty)'} is duplicated by versions ${rows.map((row) => row.version).join(', ')}.`,
      });
    }
  }

  for (const migration of local) {
    const liveRow = liveByVersion.get(migration.version);
    if (!liveRow) {
      problems.push({
        code: 'MISSING_LIVE',
        version: migration.version,
        name: migration.name,
        message: `Local migration ${migration.file} is not recorded in live history.`,
      });
      continue;
    }
    if (liveRow.name !== migration.name) {
      problems.push({
        code: 'NAME_MISMATCH',
        version: migration.version,
        name: migration.name,
        liveName: liveRow.name,
        message: `Live history version ${migration.version} is named "${liveRow.name ?? ''}", but ${migration.file} expects "${migration.name}".`,
      });
    }
  }

  for (const row of live) {
    if (!localByVersion.has(row.version)) {
      problems.push({
        code: 'MISSING_LOCAL',
        version: row.version,
        name: row.name,
        message: `Live history version ${row.version} ("${row.name ?? ''}") has no local migration file.`,
      });
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    localCount: local.length,
    liveCount: live.length,
  };
}

export async function evaluateDatabaseDrift({ local, query }) {
  let live;
  try {
    live = await readLiveHistory(query);
  } catch (error) {
    if (isMissingHistoryTable(error)) {
      return {
        ok: false,
        localCount: local.length,
        liveCount: null,
        problems: [
          {
            code: 'HISTORY_TABLE_MISSING',
            message: `The migration history table ${HISTORY_TABLE} is missing in this database. Check the database URL, or let Supabase create the history table before running this guard.`,
          },
        ],
      };
    }
    throw error;
  }
  return checkDrift(local, live);
}

function digestPlan(deletes, inserts) {
  const payload = JSON.stringify({
    deletes: [...deletes]
      .map((row) => ({ version: row.version, name: row.name }))
      .sort((a, b) => a.version.localeCompare(b.version)),
    inserts: [...inserts]
      .map((row) => ({ version: row.version, name: row.name }))
      .sort((a, b) => a.version.localeCompare(b.version)),
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * Build a history-only repair plan.
 *
 * A live row is canonical when version and name both match a local file.
 * A local file with no canonical row can be re-keyed when exactly one live row
 * represents that file under a wrong version or name. Other live rows that
 * duplicate a name already owned by a canonical local migration are deleted.
 * Anything else stops for manual review.
 */
export function buildRepairPlan(local, live) {
  const problems = [];
  const localByVersion = new Map(local.map((migration) => [migration.version, migration]));
  const liveByVersion = new Map();

  for (const row of live) {
    if (liveByVersion.has(row.version)) {
      problems.push(`Live history has duplicate version ${row.version}; repair needs manual review.`);
    }
    liveByVersion.set(row.version, row);
  }

  const canonical = new Map();
  const unmatched = [];

  for (const row of live) {
    const localFile = localByVersion.get(row.version);
    if (localFile && row.name === localFile.name) {
      canonical.set(row.version, row);
    } else {
      unmatched.push(row);
    }
  }

  const liveNameCounts = new Map();
  for (const row of live) {
    const name = row.name ?? '';
    liveNameCounts.set(name, (liveNameCounts.get(name) ?? 0) + 1);
  }

  const deletes = [];
  const inserts = [];
  const unmatchedLeft = new Set(unmatched);
  const missingLocal = local.filter((migration) => !canonical.has(migration.version));

  for (const localFile of missingLocal) {
    const candidates = unmatched.filter((row) => unmatchedLeft.has(row) && (
      row.version === localFile.version
      || row.name === localFile.fileStem
      || row.name === localFile.name
      || row.name === `${localFile.name}_${localFile.version}`
    ));

    if (candidates.length !== 1) {
      problems.push(
        candidates.length === 0
          ? `Local migration ${localFile.file} has no live history row to re-key.`
          : `Local migration ${localFile.file} matches multiple live rows: ${candidates.map((row) => `${row.version}/${row.name}`).join(', ')}.`,
      );
      continue;
    }

    const oldRow = candidates[0];
    deletes.push({
      version: oldRow.version,
      name: oldRow.name,
      reason: 'rekey-local-migration',
      localVersion: localFile.version,
      localName: localFile.name,
      localFile: localFile.file,
    });
    inserts.push({
      version: localFile.version,
      name: localFile.name,
      file: localFile.file,
    });
    unmatchedLeft.delete(oldRow);
  }

  for (const row of unmatchedLeft) {
    const name = row.name ?? '';
    const isDuplicateName = (liveNameCounts.get(name) ?? 0) > 1;
    const localNameExists = local.some((migration) => migration.name === name);
    if (isDuplicateName && localNameExists) {
      deletes.push({
        version: row.version,
        name: row.name,
        reason: 'duplicate-name',
      });
    } else {
      problems.push(`Live history row ${row.version}/${row.name} has no local file and is not a duplicate-name stray; repair needs manual review.`);
    }
  }

  if (problems.length === 0) {
    const deleteKeys = new Set(deletes.map((row) => `${row.version}\u0000${row.name}`));
    const finalHistory = [
      ...live.filter((row) => !deleteKeys.has(`${row.version}\u0000${row.name}`)),
      ...inserts.map((row) => ({ version: row.version, name: row.name })),
    ];
    const finalDrift = checkDrift(local, finalHistory);
    if (!finalDrift.ok) {
      for (const problem of finalDrift.problems) {
        problems.push(`Repair would not produce a clean ledger: ${problem.message}`);
      }
    }
  }

  const result = {
    ok: problems.length === 0,
    problems,
    deletes: [...deletes].sort((a, b) => a.version.localeCompare(b.version)),
    inserts: [...inserts].sort((a, b) => a.version.localeCompare(b.version)),
    summary: {
      localCount: local.length,
      liveCount: live.length,
      matchedCount: canonical.size,
      rekeyedCount: inserts.length,
      duplicateNameDeleteCount: deletes.filter((row) => row.reason === 'duplicate-name').length,
      deleteCount: deletes.length,
      insertCount: inserts.length,
      finalCount: live.length - deletes.length + inserts.length,
    },
  };
  result.fingerprint = result.ok ? digestPlan(result.deletes, result.inserts) : null;
  return result;
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function renderRepairSql(plan) {
  const lines = [];
  for (const row of plan.deletes) {
    lines.push(`DELETE FROM ${HISTORY_TABLE} WHERE version = ${sqlLiteral(row.version)} AND name = ${sqlLiteral(row.name)};`);
  }
  for (const row of plan.inserts) {
    lines.push(`INSERT INTO ${HISTORY_TABLE} (version, name) VALUES (${sqlLiteral(row.version)}, ${sqlLiteral(row.name)});`);
  }
  return lines.join('\n');
}
