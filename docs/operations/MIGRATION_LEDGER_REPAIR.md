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

3. **Apply only the approved plan.** First confirm the live history still has the approved count and hash for this repair (82 rows and MD5 `c72c4d765c4a1ad610b7226f05f56e4a` on 19 December 2026). If the count or hash changed, stop. The script locks the history table, checks the fingerprint again, runs inside one transaction, verifies the final history, then commits.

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

The repair changes only `supabase_migrations.schema_migrations`. A saved history snapshot is the undo for a history-only repair. Restore mode locks the table, deletes the current history rows, inserts the snapshot rows, and verifies the row count and MD5 before commit.

```sh
MIGRATION_LEDGER_DATABASE_URL="$SUPABASE_DB_URL" \
  node scripts/repair-migration-ledger.mjs \
  --restore backups/docket-mmxazcmhckngolecgyxw/live-history-20261219T174642Z.json \
  --apply
```

The snapshot holds `version` and `name` only. Restore does not restore optional `statements` or `rollback` lists. It does not re-run any migration SQL. Use a full backup instead when schema or data also changed.

Restore mode was tested on local Postgres on 19 December 2026:

- snapshot seed: 82 rows, MD5 `c72c4d765c4a1ad610b7226f05f56e4a`
- after the repair: 78 rows, MD5 `9b2e9a3c295278fbc26e485088153a40`
- after restore: 82 rows, MD5 `c72c4d765c4a1ad610b7226f05f56e4a`

Do not re-run migration files to fix history.

## Schema proof for the 21 re-keyed migrations

Checked against the live catalog on 19 December 2026 UTC with read-only queries. All 21 files are proven present live. None are blocked. A local file with no live row makes the guard fail with `MISSING_LIVE`; do not push until its schema is proven and its row is recorded.

| Migration file | Live proof |
| --- | --- |
| `20261220120000_team_work_reports.sql` | Table `public.team_work_reports` with RLS, all columns, `team_work_reports_status_check`, both indexes, and both policies. |
| `20261221120000_team_task_push_delivery.sql` | Columns `tasks.team_offer_id`, `tasks.team_offer_acknowledged_at`, `task_offers.source_task_id`, and both indexes. |
| `20261222120000_next_task_rules.sql` | Table `public.next_task_rules` with all columns, three constraints, index, RLS, four policies, authenticated grants, and function `record_next_task_preference(uuid, uuid, text, text)`. |
| `20261223120000_commitment_details.sql` | Column `meetings.details` with default `'{}'` and check `meetings_details_check`. |
| `20261223130000_meeting_planned_date.sql` | Column `meetings.planned_date` and index `meetings_user_planned_date_idx`. |
| `20261224120000_task_email_context.sql` | Columns `tasks.source_email_subject`, `source_email_from`, `source_email_received_at`, `source_email_summary`, `source_email_body`. |
| `20261224130000_calendar_sources.sql` | New connection columns, nullable token/expiry columns, auth-kind and provider checks, `calendar_events.dedupe_key` not null with unique index, tables `calendar_meeting_links` and `calendar_change_reviews` with checks, indexes and RLS. |
| `20261224131000_calendar_server_only_access.sql` | RLS on the three calendar tables, server-only grants for `calendar_connections`, `calendar_meeting_links` and `calendar_change_reviews`, authenticated select only on `external_calendars` and `calendar_events`, and both own-read policies. |
| `20261225120000_meeting_trip_link.sql` | Column `meetings.trip_id` and index `meetings_user_trip_idx`. |
| `20261226120000_admin_console_audit.sql` | Audit columns `before_value`, `after_value`, `target_label`, two indexes, append-only function and trigger, RLS enabled. |
| `20261226120100_admin_roles.sql` | Column `admins.role` not null default `'admin'` and check `admins_role_check` for owner, admin and support. |
| `20261226120200_admin_plans_entitlements_credits.sql` | Four admin tables with checks, ledger index, RLS, deny-oauth policies, three plan rows, 15 entitlement rows, and append-only function and trigger. |
| `20261226120300_admin_feature_flags_announcements.sql` | Three admin tables with RLS and deny-oauth policies, flag `announcements_enabled=true`, and settings `team_seats_per_team` and `plan_gates_open`. |
| `20261226130000_mcp_expansion.sql` | Job status/closed columns and checks, task priority column and check, deletion table with unique constraint, index, RLS and service-role grants, and four service-role-only functions. |
| `20261227120000_waiting_items.sql` | Table `public.waiting_items` with all base columns, six checks, open index, RLS and service-role grants. |
| `20261228120000_waiting_items_closure.sql` | Columns `closed_at`, `closed_reason`, `closed_evidence`, `outcome`, `outcome_at`, outcome check and closed index. |
| `20261229120000_wait_timing_overrides.sql` | Table `public.wait_timing_overrides` with primary key, checks, RLS and service-role grants. |
| `20261230120000_wait_person_timing_overrides.sql` | Table `public.wait_person_timing_overrides` with primary key, four checks, RLS and service-role grants. |
| `20261231120000_wait_person_route_overrides.sql` | Table `public.wait_person_route_overrides` with primary key, four checks, RLS and service-role grants. |
| `20270101120000_wait_person_window_overrides.sql` | Table `public.wait_person_window_overrides` with primary key, five checks, RLS and service-role grants. |
| `20270102120000_wait_ask_suggestion_state.sql` | Columns `waiting_items.ask_window_seen_at` and `ask_window_confirmed_at`. |

No local migration file is blocked.

## Final post-merge state (19 December 2026)

- Merge commit: `3e439db57e964d5757d0fb1b23637bb2a0bab3ac` (PR #838, restore mode and schema proof).
- Live history row count: **78**.
- Live history MD5: **`9b2e9a3c295278fbc26e485088153a40`**.
- Duplicate live migration names: **0**.
- Drift guard output against live history:

  ```text
  Migration history matches 78 local migrations. Names are unique.
  ```

- The 21 re-keyed versions are proven by the live catalog. They are live only because the ledger was re-keyed to their real versions; their migration SQL was not re-run.
- The local `NEXT_PUBLIC_SUPABASE_URL` with `/rest/v1/` is a local preview environment issue only. It does not affect other environments. Keep the Supabase origin without `/rest/v1/` in local preview secrets.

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
