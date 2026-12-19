# Migration ledger repair and drift guard

## The one identity rule

A migration file is named `<14-digit version>_<snake_case name>.sql`.

- **Version** = the 14-digit prefix. This is the only value `supabase db push` uses to decide whether a migration is already applied.
- **Name** = the rest of the file name without `.sql`.
- Live history is `supabase_migrations.schema_migrations`.
- One local file must have exactly one live row with the same `version` and `name`.
- A live `name` must be unique. A duplicated name is a defect even when the versions are different.
- A file that never reached live history stays **pending**. The repair script does not mark it applied. Apply it once through `supabase db push`.
- A file that did reach live history under the wrong row (for example, an apply-time `version` or a full filename in `name`) is **re-keyed**: the wrong row is deleted and one canonical row is inserted. This is only done when the row clearly matches that file and the final plan passes the drift guard.

**No migration SQL is re-run by the repair.** It changes history rows only. No table, data or function is changed.

## Why the December 2026 repair was needed

On 19 December 2026 the live Docket project (`mmxazcmhckngolecgyxw`) had 82 history rows for 78 local files:

- 57 rows already matched the local `version` and `name`.
- 21 local files were recorded live under apply-time versions (and sometimes the full file name or a reversed name).
- 4 history rows repeated a migration name that already had its correct local row.

The dry run prints every delete and insert, the exact SQL, and a SHA-256 plan fingerprint. Apply mode refuses to run if the live ledger no longer matches that fingerprint.

## Backup before any live repair

Supabase reports no downloadable backups and PITR disabled for this project. Take a full logical dump before any live ledger change. Store it outside Git, never in a public place.

Use a session pooler connection string from the Supabase Connect panel, saved as a secret (never committed):

```sh
BACKUP_DIR="backups/docket-mmxazcmhckngolecgyxw/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
supabase db dump --remote="$SUPABASE_DB_URL" -f "$BACKUP_DIR/roles.sql" --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f "$BACKUP_DIR/schema.sql"
supabase db dump --remote="$SUPABASE_DB_URL" -f "$BACKUP_DIR/data.sql" --use-copy --data-only
sha256sum "$BACKUP_DIR"/*.sql > "$BACKUP_DIR/SHA256SUMS"
```

Record the backup folder, UTC time and checksums before continuing. Keep the backup private.

## Repair steps

1. **Dry run against live history.** This does not change anything.

   ```sh
   MIGRATION_LEDGER_DATABASE_URL="$SUPABASE_DB_URL" \
     node scripts/repair-migration-ledger.mjs --dry-run
   ```

   Check the counts, every deleted row, every inserted row and the plan fingerprint.

2. **Get owner approval.** The approval request must include the backup location/time and the exact delete/add list plus SQL from the dry run.

3. **Apply only the approved plan.** The script locks the history table, checks the fingerprint again, runs inside one transaction, verifies the final history, then commits.

   ```sh
   MIGRATION_LEDGER_DATABASE_URL="$SUPABASE_DB_URL" \
     node scripts/repair-migration-ledger.mjs --apply --plan <fingerprint>
   ```

   If the fingerprint changed or verification fails, the transaction rolls back and nothing is written.

4. **Run the guard.**

   ```sh
   MIGRATION_DRIFT_DATABASE_URL="$SUPABASE_DB_URL" npm run check:migration-drift
   ```

   It must say that live history matches all local migrations and names are unique.

5. **Confirm no file will apply twice.**

   ```sh
   supabase migration list --remote="$SUPABASE_DB_URL"
   ```

   Do not run `supabase db push` to test the repair. If the guard is clean, every local version is already live, so no local migration is pending and no old file should run again.

## If the repair must be undone

The repair changes only `supabase_migrations.schema_migrations`. If the wrong plan is applied, stop. Restore the history table from the backup or reinsert the deleted rows from the backup data. Do not re-run migration files to fix history.

## Drift guard

```sh
# Live check (use before and after every production migration)
MIGRATION_DRIFT_DATABASE_URL="$SUPABASE_DB_URL" npm run check:migration-drift

# Fast offline file check (also runs in build validation without a database URL)
node scripts/check-migration-drift.mjs --if-configured
```

The guard fails when:

- a local version is missing from live history;
- a live version has no local file;
- a live name is duplicated;
- a matching version has the wrong name;
- the history table is missing.

The fresh-database migration check (`scripts/check-migrations.mjs`) runs the same comparison after it applies every migration, so local migration order and recorded names are tested together. The guard tests are in `scripts/__tests__/migrationDrift.test.mjs`.

## How to avoid this again

- Create migration files with the exact 14-digit version prefix and a unique snake_case name. Never rename or reuse a version after it reaches `main`.
- Apply production migrations through the normal Supabase migration path (`supabase db push` or the approved migration tool). Do not paste schema SQL into a SQL editor, because it does not record a local version.
- Do not edit `schema_migrations` by hand. Use this repair script only with a dry-run plan and owner approval.
- Run the drift guard before any new migration. Fix drift before adding another version.
- Keep `docs/operations/MANUAL_VERCEL_RELEASE.md` separate: merging a PR does not deploy or apply migrations.
